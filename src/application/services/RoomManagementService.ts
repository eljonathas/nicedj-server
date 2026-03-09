import {
    ApplicationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
} from "../errors/ApplicationError";
import type { RoomManagementRepository } from "../ports/RoomManagementRepository";
import {
    RoomRole,
    type Permission,
    type RoomRoleName,
} from "../../domain/entities/RoomRole";
import type { RoomAccessService } from "./RoomAccessService";

const MANAGEMENT_PERMISSIONS: Permission[] = [
    "mute_user",
    "kick_user",
    "ban_user",
    "manage_queue",
    "manage_emojis",
    "manage_roles",
    "manage_room",
    "view_audit_logs",
];

const SETTABLE_ROOM_ROLES: RoomRoleName[] = [
    "user",
    "resident_dj",
    "coordinator",
    "manager",
    "cohost",
];

export class RoomManagementService {
    constructor(
        private readonly roomAccessService: RoomAccessService,
        private readonly repository: RoomManagementRepository,
    ) {}

    async getOverview(actorUserId: string, roomId: string) {
        const access = await this.roomAccessService.getContext(
            actorUserId,
            roomId,
        );

        if (!this.hasManagementAccess(access.role)) {
            throw new ForbiddenError("You cannot access room management");
        }

        const room = await this.repository.getRoom(roomId);
        if (!room) {
            throw new NotFoundError("Room not found");
        }

        const [customEmojis, queueRestrictionUserIds] = await Promise.all([
            access.roomRole.hasPermission("manage_emojis")
                ? this.repository.listCustomEmojis(roomId)
                : Promise.resolve([]),
            access.roomRole.hasPermission("manage_queue")
                ? this.repository.listQueueRestrictionUserIds(roomId)
                : Promise.resolve([]),
        ]);

        return {
            room,
            customEmojis,
            queueRestrictionUserIds,
        };
    }

    async getAuditLogs(actorUserId: string, roomId: string, limit = 30) {
        await this.roomAccessService.assertPermission(
            actorUserId,
            roomId,
            "view_audit_logs",
        );

        return this.repository.listAuditLogs(
            roomId,
            Math.max(1, Math.min(limit, 50)),
        );
    }

    async updateSettings(
        actorUserId: string,
        roomId: string,
        input: {
            name: string;
            description: string;
            queueLocked: boolean;
        },
    ) {
        await this.roomAccessService.assertPermission(
            actorUserId,
            roomId,
            "manage_room",
        );

        const room = await this.repository.getRoom(roomId);
        if (!room) {
            throw new NotFoundError("Room not found");
        }

        const name = this.sanitizeRoomName(input.name);
        const description = this.sanitizeRoomDescription(input.description);
        const queueLocked = Boolean(input.queueLocked);

        await this.repository.updateRoomSettings(roomId, {
            name,
            description,
            queueLocked,
        });
        await this.repository.writeAuditLog({
            roomId,
            actorId: actorUserId,
            action: "room_updated",
            details: {
                previous: {
                    name: room.name,
                    description: room.description,
                    queueLocked: room.queueLocked,
                },
                next: {
                    name,
                    description,
                    queueLocked,
                },
            },
        });

        return this.requireRoom(roomId);
    }

    async setRole(
        actorUserId: string,
        roomId: string,
        targetUserId: string,
        requestedRole: string | null | undefined,
    ) {
        const access = await this.roomAccessService.assertPermission(
            actorUserId,
            roomId,
            "manage_roles",
        );

        if (!targetUserId || actorUserId === targetUserId) {
            throw new ForbiddenError("You cannot update this role");
        }

        const room = await this.requireRoom(roomId);
        await this.requireUser(targetUserId);

        const currentRole = await this.getUserRole(
            room.ownerId,
            roomId,
            targetUserId,
        );
        const nextRole = this.parseSettableRole(requestedRole);

        if (!RoomRole.canManage(access.role, currentRole)) {
            throw new ForbiddenError(
                "You cannot manage a user with the same or higher role",
            );
        }

        if (!RoomRole.canAssignRole(access.role, nextRole)) {
            throw new ForbiddenError("You cannot assign this role");
        }

        if (nextRole === "user") {
            await this.repository.clearRole(targetUserId, roomId);
        } else {
            await this.repository.setRole({
                userId: targetUserId,
                roomId,
                role: nextRole,
            });
        }

        await this.repository.writeAuditLog({
            roomId,
            actorId: actorUserId,
            action: "role_updated",
            targetId: targetUserId,
            details: {
                previousRole: currentRole,
                nextRole,
            },
        });

        return {
            userId: targetUserId,
            role: nextRole,
        };
    }

    async setQueueRestriction(
        actorUserId: string,
        roomId: string,
        targetUserId: string,
        blocked: boolean,
    ) {
        const access = await this.roomAccessService.assertPermission(
            actorUserId,
            roomId,
            "manage_queue",
        );

        if (!targetUserId || actorUserId === targetUserId) {
            throw new ForbiddenError("You cannot update this queue access");
        }

        const room = await this.requireRoom(roomId);
        await this.requireUser(targetUserId);

        const targetRole = await this.getUserRole(
            room.ownerId,
            roomId,
            targetUserId,
        );
        if (!RoomRole.canManage(access.role, targetRole)) {
            throw new ForbiddenError(
                "You cannot manage queue access for this user",
            );
        }

        if (blocked) {
            await this.repository.setQueueRestriction({
                roomId,
                userId: targetUserId,
                actorId: actorUserId,
                reason: "Blocked from DJ queue by room staff",
            });
        } else {
            await this.repository.clearQueueRestriction(roomId, targetUserId);
        }

        await this.repository.writeAuditLog({
            roomId,
            actorId: actorUserId,
            action: blocked ? "queue_access_blocked" : "queue_access_restored",
            targetId: targetUserId,
        });

        return {
            userId: targetUserId,
            blocked,
        };
    }

    async createCustomEmoji(
        actorUserId: string,
        roomId: string,
        input: { shortcode: string; imageUrl: string },
    ) {
        await this.roomAccessService.assertPermission(
            actorUserId,
            roomId,
            "manage_emojis",
        );
        await this.requireRoom(roomId);

        const shortcode = this.sanitizeShortcode(input.shortcode);
        const imageUrl = this.sanitizeHttpUrl(input.imageUrl);

        const existing = await this.repository.findCustomEmojiByShortcode(
            roomId,
            shortcode,
        );
        if (existing) {
            throw new ConflictError("This emoji shortcode already exists");
        }

        const emoji = await this.repository.createCustomEmoji({
            roomId,
            shortcode,
            imageUrl,
            createdById: actorUserId,
        });

        await this.repository.writeAuditLog({
            roomId,
            actorId: actorUserId,
            action: "emoji_created",
            targetId: emoji.id,
            details: {
                shortcode: emoji.shortcode,
            },
        });

        return emoji;
    }

    async deleteCustomEmoji(
        actorUserId: string,
        roomId: string,
        emojiId: string,
    ) {
        await this.roomAccessService.assertPermission(
            actorUserId,
            roomId,
            "manage_emojis",
        );

        const emoji = await this.repository.findCustomEmojiById(roomId, emojiId);
        if (!emoji) {
            throw new NotFoundError("Emoji not found");
        }

        await this.repository.deleteCustomEmoji(roomId, emojiId);
        await this.repository.writeAuditLog({
            roomId,
            actorId: actorUserId,
            action: "emoji_deleted",
            targetId: emojiId,
            details: {
                shortcode: emoji.shortcode,
            },
        });

        return {
            id: emojiId,
        };
    }

    private hasManagementAccess(role: RoomRoleName) {
        return MANAGEMENT_PERMISSIONS.some((permission) =>
            new RoomRole("actor", "room", role).hasPermission(permission),
        );
    }

    private async requireRoom(roomId: string) {
        const room = await this.repository.getRoom(roomId);
        if (!room) {
            throw new NotFoundError("Room not found");
        }

        return room;
    }

    private async requireUser(userId: string) {
        if (!(await this.repository.userExists(userId))) {
            throw new NotFoundError("User not found");
        }
    }

    private async getUserRole(
        ownerId: string,
        roomId: string,
        userId: string,
    ) {
        return RoomRole.normalize(
            await this.repository.findAssignedRole(userId, roomId),
            {
                fallback: "user",
                isRoomOwner: ownerId === userId,
            },
        );
    }

    private parseSettableRole(value: string | null | undefined) {
        if (value == null || value === "") {
            return "user" as RoomRoleName;
        }

        const nextRole = RoomRole.normalize(value, { fallback: "guest" });
        if (!SETTABLE_ROOM_ROLES.includes(nextRole)) {
            throw new ApplicationError("Invalid room role");
        }

        return nextRole;
    }

    private sanitizeRoomName(value: string) {
        const nextValue = value.trim();
        if (nextValue.length < 2 || nextValue.length > 150) {
            throw new ApplicationError("Room name must have between 2 and 150 characters");
        }

        return nextValue;
    }

    private sanitizeRoomDescription(value: string) {
        const nextValue = value.trim();
        if (nextValue.length < 2 || nextValue.length > 500) {
            throw new ApplicationError(
                "Room description must have between 2 and 500 characters",
            );
        }

        return nextValue;
    }

    private sanitizeShortcode(value: string) {
        const nextValue = value.trim().replace(/^:+|:+$/g, "").toLowerCase();
        if (!/^[a-z0-9_]{2,24}$/.test(nextValue)) {
            throw new ApplicationError("Emoji shortcode is invalid");
        }

        return nextValue;
    }

    private sanitizeHttpUrl(value: string) {
        const nextValue = value.trim();
        let parsed: URL;
        try {
            parsed = new URL(nextValue);
        } catch {
            throw new ApplicationError("Emoji image URL is invalid");
        }

        if (!["http:", "https:"].includes(parsed.protocol)) {
            throw new ApplicationError("Emoji image URL is invalid");
        }

        return parsed.toString();
    }
}

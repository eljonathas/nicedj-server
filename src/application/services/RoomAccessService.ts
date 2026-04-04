import {
    normalizeRoomRoleName,
    RoomRole,
    type Permission,
    type RoomRoleName,
} from "../../domain/entities/RoomRole";
import {
    type RoomAccessRecord,
    type RoomAccessRepository,
} from "../ports/RoomAccessRepository";

export type RoomAccessContext = {
    ownerId: string;
    queueLocked: boolean;
    isPrivate: boolean;
    role: RoomRoleName;
    roomRole: RoomRole;
};

export interface RoomAccessErrorLike {
    message: string;
    status: 403 | 404;
}

export class RoomAccessError extends Error {
    constructor(
        message: string,
        public readonly status: 403 | 404,
    ) {
        super(message);
    }
}

export function canAccessRoom(
    room: Pick<RoomAccessRecord, "ownerId" | "isPrivate">,
    userId: string | null | undefined,
    hasExplicitRole: boolean,
) {
    if (!room.isPrivate) {
        return true;
    }

    if (!userId) {
        return false;
    }

    return room.ownerId === userId || hasExplicitRole || Boolean(userId);
}

export function getRoomPermissionErrorMessage(permission: Permission) {
    switch (permission) {
        case "send_chat":
            return "You cannot chat in this room";
        case "join_queue":
            return "You cannot join the DJ queue in this room";
        case "mute_user":
            return "You cannot mute users in this room";
        case "kick_user":
            return "You cannot kick users in this room";
        case "ban_user":
            return "You cannot ban users in this room";
        case "clear_chat":
            return "You cannot clear the room chat";
        case "manage_queue":
            return "You cannot manage the DJ queue in this room";
        case "manage_emojis":
            return "You cannot manage room emojis";
        case "manage_roles":
            return "You cannot manage room roles";
        case "manage_room":
            return "You cannot manage this room";
        case "view_audit_logs":
            return "You cannot view room audit logs";
        case "delete_room":
            return "You cannot delete this room";
        default:
            return "You do not have permission for this action";
    }
}

export class RoomAccessService {
    constructor(private readonly repository: RoomAccessRepository) {}

    async getContext(
        userId: string,
        roomId: string,
    ): Promise<RoomAccessContext> {
        const room = await this.repository.findRoomById(roomId);
        if (!room) {
            throw new RoomAccessError("Room not found", 404);
        }

        const [assignedRole, isBanned] = await Promise.all([
            this.repository.findAssignedRole(userId, roomId),
            this.repository.hasActiveBan(userId, roomId, new Date()),
        ]);

        if (isBanned && room.ownerId === userId) {
            throw new RoomAccessError("You are banned from this room", 403);
        }

        if (!canAccessRoom(room, userId, Boolean(assignedRole))) {
            throw new RoomAccessError("Room not found", 404);
        }

        const role = normalizeRoomRoleName(assignedRole, {
            fallback: "user",
            isRoomOwner: room.ownerId === userId,
        });

        return {
            ownerId: room.ownerId,
            queueLocked: room.queueLocked,
            isPrivate: room.isPrivate,
            role,
            roomRole: new RoomRole(userId, roomId, role),
        };
    }

    async assertPermission(
        userId: string,
        roomId: string,
        permission: Permission,
    ) {
        const access = await this.getContext(userId, roomId);
        if (!access.roomRole.hasPermission(permission)) {
            throw new RoomAccessError(
                getRoomPermissionErrorMessage(permission),
                403,
            );
        }

        return access;
    }

    async hasQueueRestriction(userId: string, roomId: string) {
        return this.repository.hasQueueRestriction(userId, roomId);
    }
}

import { and, eq, gt, isNull, or } from "drizzle-orm";
import { normalizeRoomRoleName, RoomRole, type Permission, type RoomRoleName } from "../../domain/entities/RoomRole";
import { db } from "../../infra/db";
import { bansTable, roomRolesTable, roomsTable } from "../../infra/db/schema";

type RoomRecord = {
    id: string;
    ownerId: string;
    queueLocked: boolean;
    isPrivate: boolean;
};

export type RoomAccessContext = {
    ownerId: string;
    queueLocked: boolean;
    isPrivate: boolean;
    role: RoomRoleName;
    roomRole: RoomRole;
};

export class RoomAccessError extends Error {
    constructor(message: string, public readonly status: 403 | 404) {
        super(message);
    }
}

export function canAccessRoom(room: Pick<RoomRecord, "ownerId" | "isPrivate">, userId: string | null | undefined, hasExplicitRole: boolean) {
    if (!room.isPrivate) {
        return true;
    }

    if (!userId) {
        return false;
    }

    return room.ownerId === userId || hasExplicitRole;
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
        default:
            return "You do not have permission for this action";
    }
}

async function getRoomRecord(roomId: string): Promise<RoomRecord> {
    const room = await db
        .select({
            id: roomsTable.id,
            ownerId: roomsTable.ownerId,
            queueLocked: roomsTable.queueLocked,
            isPrivate: roomsTable.isPrivate,
        })
        .from(roomsTable)
        .where(eq(roomsTable.id, roomId));

    if (!room[0]) {
        throw new RoomAccessError("Room not found", 404);
    }

    return room[0];
}

async function getAssignedRole(userId: string, roomId: string) {
    const role = await db
        .select({ role: roomRolesTable.role })
        .from(roomRolesTable)
        .where(and(eq(roomRolesTable.userId, userId), eq(roomRolesTable.roomId, roomId)));

    return role[0]?.role ?? null;
}

async function getActiveBan(roomId: string, userId: string) {
    const now = new Date();
    const ban = await db
        .select({ id: bansTable.id })
        .from(bansTable)
        .where(
            and(
                eq(bansTable.roomId, roomId),
                eq(bansTable.userId, userId),
                or(isNull(bansTable.expiresAt), gt(bansTable.expiresAt, now))
            )
        );

    return ban[0] ?? null;
}

export async function getRoomAccessContext(userId: string, roomId: string): Promise<RoomAccessContext> {
    const room = await getRoomRecord(roomId);
    const [assignedRole, activeBan] = await Promise.all([
        getAssignedRole(userId, roomId),
        getActiveBan(roomId, userId),
    ]);

    if (activeBan) {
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

export async function assertRoomPermission(userId: string, roomId: string, permission: Permission) {
    const access = await getRoomAccessContext(userId, roomId);

    if (!access.roomRole.hasPermission(permission)) {
        throw new RoomAccessError(getRoomPermissionErrorMessage(permission), 403);
    }

    return access;
}

import { and, eq, gt, isNull, or } from "drizzle-orm";
import type { RoomAccessRepository } from "../../application/ports/RoomAccessRepository";
import { db } from "../db";
import {
    bansTable,
    roomQueueRestrictionsTable,
    roomRolesTable,
    roomsTable,
} from "../db/schema";

export class DrizzleRoomAccessRepository implements RoomAccessRepository {
    async findRoomById(roomId: string) {
        const room = await db
            .select({
                id: roomsTable.id,
                ownerId: roomsTable.ownerId,
                queueLocked: roomsTable.queueLocked,
                isPrivate: roomsTable.isPrivate,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId));

        return room[0] ?? null;
    }

    async findAssignedRole(userId: string, roomId: string) {
        const role = await db
            .select({ role: roomRolesTable.role })
            .from(roomRolesTable)
            .where(and(eq(roomRolesTable.userId, userId), eq(roomRolesTable.roomId, roomId)));

        return role[0]?.role ?? null;
    }

    async hasActiveBan(userId: string, roomId: string, now: Date) {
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

        return Boolean(ban[0]);
    }

    async hasQueueRestriction(userId: string, roomId: string) {
        const restriction = await db
            .select({ id: roomQueueRestrictionsTable.id })
            .from(roomQueueRestrictionsTable)
            .where(
                and(
                    eq(roomQueueRestrictionsTable.roomId, roomId),
                    eq(roomQueueRestrictionsTable.userId, userId),
                ),
            );

        return Boolean(restriction[0]);
    }

    async assignRole(input: { userId: string; roomId: string; role: string }) {
        await db.insert(roomRolesTable).values({
            id: crypto.randomUUID(),
            userId: input.userId,
            roomId: input.roomId,
            role: input.role,
        }).onConflictDoNothing();
    }
}

import { and, eq, or } from "drizzle-orm";
import type { RoomQueryRepository } from "../../application/ports/RoomQueryRepository";
import { db } from "../db";
import { roomRolesTable, roomsTable, usersTable } from "../db/schema";

export class DrizzleRoomQueryRepository implements RoomQueryRepository {
    private readonly baseSelect = {
        id: roomsTable.id,
        name: roomsTable.name,
        slug: roomsTable.slug,
        description: roomsTable.description,
        ownerId: roomsTable.ownerId,
        ownerUsername: usersTable.username,
        capacity: roomsTable.capacity,
        isPrivate: roomsTable.isPrivate,
        queueLocked: roomsTable.queueLocked,
    };

    async listVisibleRooms(userId?: string | null) {
        if (!userId) {
            return db
                .select(this.baseSelect)
                .from(roomsTable)
                .leftJoin(usersTable, eq(usersTable.id, roomsTable.ownerId))
                .where(eq(roomsTable.isPrivate, false))
                .limit(50);
        }

        return db
            .select(this.baseSelect)
            .from(roomsTable)
            .leftJoin(usersTable, eq(usersTable.id, roomsTable.ownerId))
            .leftJoin(
                roomRolesTable,
                and(
                    eq(roomRolesTable.roomId, roomsTable.id),
                    eq(roomRolesTable.userId, userId)
                )
            )
            .where(
                or(
                    eq(roomsTable.isPrivate, false),
                    eq(roomsTable.ownerId, userId),
                    eq(roomRolesTable.userId, userId)
                )
            )
            .limit(50);
    }

    async findVisibleRoomBySlug(slug: string, userId?: string | null) {
        const rooms = !userId
            ? await db
                .select(this.baseSelect)
                .from(roomsTable)
                .leftJoin(usersTable, eq(usersTable.id, roomsTable.ownerId))
                .where(and(eq(roomsTable.slug, slug), eq(roomsTable.isPrivate, false)))
            : await db
                .select(this.baseSelect)
                .from(roomsTable)
                .leftJoin(usersTable, eq(usersTable.id, roomsTable.ownerId))
                .leftJoin(
                    roomRolesTable,
                    and(
                        eq(roomRolesTable.roomId, roomsTable.id),
                        eq(roomRolesTable.userId, userId)
                    )
                )
                .where(
                    and(
                        eq(roomsTable.slug, slug),
                        or(
                            eq(roomsTable.isPrivate, false),
                            eq(roomsTable.ownerId, userId),
                            eq(roomRolesTable.userId, userId)
                        )
                    )
                );

        return rooms[0] ?? null;
    }
}

import { and, desc, eq, inArray } from "drizzle-orm";
import type {
    RoomManagementRepository,
    RoomAuditLogRecord,
    RoomCustomEmojiRecord,
} from "../../application/ports/RoomManagementRepository";
import { db } from "../db";
import {
    auditLogsTable,
    roomCustomEmojisTable,
    roomQueueRestrictionsTable,
    roomRolesTable,
    roomsTable,
    usersTable,
} from "../db/schema";

export class DrizzleRoomManagementRepository
    implements RoomManagementRepository
{
    async getRoom(roomId: string) {
        const rooms = await db
            .select({
                id: roomsTable.id,
                ownerId: roomsTable.ownerId,
                name: roomsTable.name,
                slug: roomsTable.slug,
                description: roomsTable.description,
                queueLocked: roomsTable.queueLocked,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId));

        return rooms[0] ?? null;
    }

    async userExists(userId: string) {
        const users = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(eq(usersTable.id, userId));

        return Boolean(users[0]);
    }

    async findAssignedRole(userId: string, roomId: string) {
        const roles = await db
            .select({ role: roomRolesTable.role })
            .from(roomRolesTable)
            .where(
                and(
                    eq(roomRolesTable.userId, userId),
                    eq(roomRolesTable.roomId, roomId),
                ),
            );

        return roles[0]?.role ?? null;
    }

    async setRole(input: { userId: string; roomId: string; role: string }) {
        await db
            .insert(roomRolesTable)
            .values({
                id: crypto.randomUUID(),
                userId: input.userId,
                roomId: input.roomId,
                role: input.role,
                assignedAt: new Date(),
            })
            .onConflictDoUpdate({
                target: [roomRolesTable.userId, roomRolesTable.roomId],
                set: {
                    role: input.role,
                    assignedAt: new Date(),
                },
            });
    }

    async clearRole(userId: string, roomId: string) {
        await db
            .delete(roomRolesTable)
            .where(
                and(
                    eq(roomRolesTable.userId, userId),
                    eq(roomRolesTable.roomId, roomId),
                ),
            );
    }

    async listQueueRestrictionUserIds(roomId: string) {
        const rows = await db
            .select({ userId: roomQueueRestrictionsTable.userId })
            .from(roomQueueRestrictionsTable)
            .where(eq(roomQueueRestrictionsTable.roomId, roomId));

        return rows.map((row) => row.userId);
    }

    async setQueueRestriction(input: {
        roomId: string;
        userId: string;
        actorId: string;
        reason: string;
    }) {
        await db
            .insert(roomQueueRestrictionsTable)
            .values({
                id: crypto.randomUUID(),
                roomId: input.roomId,
                userId: input.userId,
                actorId: input.actorId,
                reason: input.reason,
                createdAt: new Date(),
            })
            .onConflictDoNothing();
    }

    async clearQueueRestriction(roomId: string, userId: string) {
        await db
            .delete(roomQueueRestrictionsTable)
            .where(
                and(
                    eq(roomQueueRestrictionsTable.roomId, roomId),
                    eq(roomQueueRestrictionsTable.userId, userId),
                ),
            );
    }

    async listCustomEmojis(roomId: string) {
        const rows = await db
            .select({
                id: roomCustomEmojisTable.id,
                shortcode: roomCustomEmojisTable.shortcode,
                imageUrl: roomCustomEmojisTable.imageUrl,
                createdById: roomCustomEmojisTable.createdById,
                createdByUsername: usersTable.username,
                createdAt: roomCustomEmojisTable.createdAt,
            })
            .from(roomCustomEmojisTable)
            .leftJoin(
                usersTable,
                eq(usersTable.id, roomCustomEmojisTable.createdById),
            )
            .where(eq(roomCustomEmojisTable.roomId, roomId))
            .orderBy(roomCustomEmojisTable.createdAt);

        return rows as RoomCustomEmojiRecord[];
    }

    async findCustomEmojiById(roomId: string, emojiId: string) {
        const rows = await db
            .select({
                id: roomCustomEmojisTable.id,
                shortcode: roomCustomEmojisTable.shortcode,
                imageUrl: roomCustomEmojisTable.imageUrl,
                createdById: roomCustomEmojisTable.createdById,
                createdByUsername: usersTable.username,
                createdAt: roomCustomEmojisTable.createdAt,
            })
            .from(roomCustomEmojisTable)
            .leftJoin(
                usersTable,
                eq(usersTable.id, roomCustomEmojisTable.createdById),
            )
            .where(
                and(
                    eq(roomCustomEmojisTable.roomId, roomId),
                    eq(roomCustomEmojisTable.id, emojiId),
                ),
            );

        return rows[0] ?? null;
    }

    async findCustomEmojiByShortcode(roomId: string, shortcode: string) {
        const rows = await db
            .select({
                id: roomCustomEmojisTable.id,
                shortcode: roomCustomEmojisTable.shortcode,
                imageUrl: roomCustomEmojisTable.imageUrl,
                createdById: roomCustomEmojisTable.createdById,
                createdByUsername: usersTable.username,
                createdAt: roomCustomEmojisTable.createdAt,
            })
            .from(roomCustomEmojisTable)
            .leftJoin(
                usersTable,
                eq(usersTable.id, roomCustomEmojisTable.createdById),
            )
            .where(
                and(
                    eq(roomCustomEmojisTable.roomId, roomId),
                    eq(roomCustomEmojisTable.shortcode, shortcode),
                ),
            );

        return rows[0] ?? null;
    }

    async createCustomEmoji(input: {
        roomId: string;
        shortcode: string;
        imageUrl: string;
        createdById: string;
    }) {
        const id = crypto.randomUUID();
        const createdAt = new Date();

        await db.insert(roomCustomEmojisTable).values({
            id,
            roomId: input.roomId,
            shortcode: input.shortcode,
            imageUrl: input.imageUrl,
            createdById: input.createdById,
            createdAt,
        });

        return (
            (await this.findCustomEmojiById(input.roomId, id)) ?? {
                id,
                shortcode: input.shortcode,
                imageUrl: input.imageUrl,
                createdById: input.createdById,
                createdByUsername: null,
                createdAt,
            }
        );
    }

    async deleteCustomEmoji(roomId: string, emojiId: string) {
        await db
            .delete(roomCustomEmojisTable)
            .where(
                and(
                    eq(roomCustomEmojisTable.roomId, roomId),
                    eq(roomCustomEmojisTable.id, emojiId),
                ),
            );
    }

    async updateRoomSettings(
        roomId: string,
        input: { name: string; description: string; queueLocked: boolean },
    ) {
        await db
            .update(roomsTable)
            .set({
                name: input.name,
                description: input.description,
                queueLocked: input.queueLocked,
                updatedAt: new Date(),
            })
            .where(eq(roomsTable.id, roomId));
    }

    async writeAuditLog(input: {
        roomId: string;
        actorId: string;
        action: string;
        targetId?: string | null;
        details?: Record<string, unknown>;
    }) {
        await db.insert(auditLogsTable).values({
            id: crypto.randomUUID(),
            roomId: input.roomId,
            actorId: input.actorId,
            action: input.action,
            targetId: input.targetId ?? null,
            details: input.details ?? {},
            createdAt: new Date(),
        });
    }

    async listAuditLogs(roomId: string, limit: number) {
        const rows = await db
            .select({
                id: auditLogsTable.id,
                action: auditLogsTable.action,
                actorId: auditLogsTable.actorId,
                targetId: auditLogsTable.targetId,
                details: auditLogsTable.details,
                createdAt: auditLogsTable.createdAt,
            })
            .from(auditLogsTable)
            .where(eq(auditLogsTable.roomId, roomId))
            .orderBy(desc(auditLogsTable.createdAt))
            .limit(limit);

        const userIds = Array.from(
            new Set(
                rows.flatMap((row) =>
                    [row.actorId, row.targetId].filter(
                        (value): value is string => Boolean(value),
                    ),
                ),
            ),
        );
        const users =
            userIds.length > 0
                ? await db
                      .select({
                          id: usersTable.id,
                          username: usersTable.username,
                      })
                      .from(usersTable)
                      .where(inArray(usersTable.id, userIds))
                : [];
        const usernamesById = new Map(
            users.map((user) => [user.id, user.username]),
        );

        return rows.map(
            (row): RoomAuditLogRecord => ({
                id: row.id,
                action: row.action,
                actorId: row.actorId,
                actorUsername: usernamesById.get(row.actorId) ?? null,
                targetId: row.targetId,
                targetUsername: row.targetId
                    ? usernamesById.get(row.targetId) ?? null
                    : null,
                details: (row.details as Record<string, unknown>) ?? {},
                createdAt: row.createdAt,
            }),
        );
    }
}

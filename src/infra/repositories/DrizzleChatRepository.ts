import { and, desc, eq } from "drizzle-orm";
import type { ChatRepository } from "../../application/ports/ChatRepository";
import { db } from "../db";
import { chatMessagesTable, roomRolesTable, roomsTable, usersTable } from "../db/schema";

export class DrizzleChatRepository implements ChatRepository {
    async getRoomOwnerId(roomId: string) {
        const room = await db
            .select({ ownerId: roomsTable.ownerId })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId));

        return room[0]?.ownerId ?? null;
    }

    async listRoomMessages(roomId: string, limit: number, offset: number) {
        return db
            .select({
                id: chatMessagesTable.id,
                roomId: chatMessagesTable.roomId,
                userId: chatMessagesTable.userId,
                username: usersTable.username,
                avatar: usersTable.avatar,
                platformRole: usersTable.platformRole,
                role: roomRolesTable.role,
                content: chatMessagesTable.content,
                timestamp: chatMessagesTable.createdAt,
            })
            .from(chatMessagesTable)
            .innerJoin(usersTable, eq(chatMessagesTable.userId, usersTable.id))
            .leftJoin(
                roomRolesTable,
                and(
                    eq(roomRolesTable.userId, chatMessagesTable.userId),
                    eq(roomRolesTable.roomId, chatMessagesTable.roomId)
                )
            )
            .where(eq(chatMessagesTable.roomId, roomId))
            .orderBy(desc(chatMessagesTable.createdAt))
            .limit(limit)
            .offset(offset);
    }

    async findMessage(roomId: string, messageId: string) {
        const message = await db
            .select({
                id: chatMessagesTable.id,
                roomId: chatMessagesTable.roomId,
                userId: chatMessagesTable.userId,
            })
            .from(chatMessagesTable)
            .where(and(eq(chatMessagesTable.id, messageId), eq(chatMessagesTable.roomId, roomId)));

        return message[0] ?? null;
    }

    async deleteMessage(roomId: string, messageId: string) {
        await db
            .delete(chatMessagesTable)
            .where(and(eq(chatMessagesTable.id, messageId), eq(chatMessagesTable.roomId, roomId)));
    }

    async clearRoomMessages(roomId: string) {
        await db
            .delete(chatMessagesTable)
            .where(eq(chatMessagesTable.roomId, roomId));
    }
}

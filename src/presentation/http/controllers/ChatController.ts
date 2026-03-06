import { Context } from "hono";
import { db } from "../../../infra/db";
import { chatMessagesTable, usersTable } from "../../../infra/db/schema";
import { eq, and, desc } from "drizzle-orm";

export class ChatController {
    async getMessages(c: Context) {
        const roomId = c.req.param("roomId");
        const limit = Number(c.req.query("limit")) || 50;
        const offset = Number(c.req.query("offset")) || 0;

        const messages = await db
            .select({
                id: chatMessagesTable.id,
                userId: chatMessagesTable.userId,
                username: usersTable.username,
                content: chatMessagesTable.content,
                timestamp: chatMessagesTable.createdAt,
            })
            .from(chatMessagesTable)
            .innerJoin(usersTable, eq(chatMessagesTable.userId, usersTable.id))
            .where(eq(chatMessagesTable.roomId, roomId))
            .orderBy(desc(chatMessagesTable.createdAt))
            .limit(limit)
            .offset(offset);

        return c.json(messages.reverse());
    }

    async deleteMessage(c: Context) {
        const messageId = c.req.param("messageId");

        await db
            .delete(chatMessagesTable)
            .where(eq(chatMessagesTable.id, messageId));

        return c.json({ success: true });
    }

    async clearChat(c: Context) {
        const roomId = c.req.param("roomId");

        await db
            .delete(chatMessagesTable)
            .where(eq(chatMessagesTable.roomId, roomId));

        return c.json({ success: true });
    }
}

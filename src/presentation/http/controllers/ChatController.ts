import type { Context } from "hono";
import { db } from "../../../infra/db";
import { chatMessagesTable, roomRolesTable, roomsTable, usersTable } from "../../../infra/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { normalizePlatformRoleName } from "../../../domain/entities/PlatformRole";
import { normalizeRoomRoleName } from "../../../domain/entities/RoomRole";
import { presentUserAvatarList } from "../../shared/avatarPresenter";
import { RoomAccessError, assertRoomPermission, getRoomAccessContext } from "../../shared/roomAccess";

export class ChatController {
    async getMessages(c: Context) {
        const userId = c.get("userId") as string;
        const roomId = c.req.param("roomId") || "";
        const limit = Math.min(100, Math.max(1, Number(c.req.query("limit")) || 50));
        const offset = Math.max(0, Number(c.req.query("offset")) || 0);

        try {
            await getRoomAccessContext(userId, roomId);
        } catch (error) {
            if (error instanceof RoomAccessError) {
                return c.json({ error: error.message }, error.status);
            }
            return c.json({ error: "Internal server error" }, 500);
        }

        const room = await db
            .select({ ownerId: roomsTable.ownerId })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId));

        const ownerId = room[0]?.ownerId ?? null;

        const messages = await db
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

        const hydratedMessages = await presentUserAvatarList(messages.reverse());

        return c.json(hydratedMessages.map((message) => ({
            ...message,
            role: normalizeRoomRoleName(message.role, {
                fallback: "user",
                isRoomOwner: ownerId === message.userId,
            }),
            platformRole: normalizePlatformRoleName(message.platformRole),
        })));
    }

    async deleteMessage(c: Context) {
        const actorId = c.get("userId") as string;
        const roomId = c.req.param("roomId") || "";
        const messageId = c.req.param("messageId") || "";
        const message = await db
            .select({
                id: chatMessagesTable.id,
                roomId: chatMessagesTable.roomId,
                userId: chatMessagesTable.userId,
            })
            .from(chatMessagesTable)
            .where(and(eq(chatMessagesTable.id, messageId), eq(chatMessagesTable.roomId, roomId)));

        if (!message[0]) {
            return c.json({ error: "Message not found" }, 404);
        }

        try {
            await getRoomAccessContext(actorId, roomId);

            if (message[0].userId !== actorId) {
                await assertRoomPermission(actorId, roomId, "clear_chat");
            }
        } catch (error) {
            if (error instanceof RoomAccessError) {
                return c.json({ error: error.message }, error.status);
            }
            return c.json({ error: "Internal server error" }, 500);
        }

        await db
            .delete(chatMessagesTable)
            .where(and(eq(chatMessagesTable.id, messageId), eq(chatMessagesTable.roomId, roomId)));

        return c.json({ success: true });
    }

    async clearChat(c: Context) {
        const actorId = c.get("userId") as string;
        const roomId = c.req.param("roomId") || "";

        try {
            await assertRoomPermission(actorId, roomId, "clear_chat");
        } catch (error) {
            if (error instanceof RoomAccessError) {
                return c.json({ error: error.message }, error.status);
            }
            return c.json({ error: "Internal server error" }, 500);
        }

        await db
            .delete(chatMessagesTable)
            .where(eq(chatMessagesTable.roomId, roomId));

        return c.json({ success: true });
    }
}

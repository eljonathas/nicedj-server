import type { Context } from "hono";
import { NotFoundError } from "../../../application/errors/ApplicationError";
import { ChatService } from "../../../application/services/ChatService";
import { RoomAccessError } from "../../../application/services/RoomAccessService";
import { normalizePlatformRoleName } from "../../../domain/entities/PlatformRole";
import { normalizeRoomRoleName } from "../../../domain/entities/RoomRole";
import { presentUserAvatarList } from "../../shared/avatarPresenter";

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  async getMessages(c: Context) {
    const userId = c.get("userId") as string;
    const roomId = c.req.param("roomId") || "";
    const limit = Math.min(
      100,
      Math.max(1, Number(c.req.query("limit")) || 50),
    );
    const offset = Math.max(0, Number(c.req.query("offset")) || 0);

    try {
      const { ownerId, messages } = await this.chatService.getMessages(
        userId,
        roomId,
        limit,
        offset,
      );
      const hydratedMessages = await presentUserAvatarList(messages.reverse());

      return c.json(
        hydratedMessages.map((message) => ({
          ...message,
          role: normalizeRoomRoleName(message.role, {
            fallback: "user",
            isRoomOwner: ownerId === message.userId,
          }),
          platformRole: normalizePlatformRoleName(message.platformRole),
        })),
      );
    } catch (error) {
      if (error instanceof RoomAccessError) {
        return c.json({ error: error.message }, error.status);
      }

      return c.json({ error: "Internal server error" }, 500);
    }
  }

  async deleteMessage(c: Context) {
    const actorId = c.get("userId") as string;
    const roomId = c.req.param("roomId") || "";
    const messageId = c.req.param("messageId") || "";

    try {
      await this.chatService.deleteMessage(actorId, roomId, messageId);
    } catch (error) {
      if (error instanceof RoomAccessError) {
        return c.json({ error: error.message }, error.status);
      }

      if (error instanceof NotFoundError) {
        return c.json({ error: error.message }, 404);
      }

      return c.json({ error: "Internal server error" }, 500);
    }

    return c.json({ success: true });
  }

  async clearChat(c: Context) {
    const actorId = c.get("userId") as string;
    const roomId = c.req.param("roomId") || "";

    try {
      await this.chatService.clearChat(actorId, roomId);
    } catch (error) {
      if (error instanceof RoomAccessError) {
        return c.json({ error: error.message }, error.status);
      }
      return c.json({ error: "Internal server error" }, 500);
    }

    return c.json({ success: true });
  }
}

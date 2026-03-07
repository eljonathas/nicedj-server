import type {
    ChatMessageRecord,
    ChatRepository,
} from "../ports/ChatRepository";
import { RoomAccessService } from "./RoomAccessService";
import { NotFoundError } from "../errors/ApplicationError";

export type ChatMessagesView = {
    ownerId: string | null;
    messages: ChatMessageRecord[];
};

export class ChatService {
    constructor(
        private readonly chatRepository: ChatRepository,
        private readonly roomAccessService: RoomAccessService,
    ) {}

    async getMessages(
        userId: string,
        roomId: string,
        limit: number,
        offset: number,
    ): Promise<ChatMessagesView> {
        await this.roomAccessService.getContext(userId, roomId);

        const [ownerId, messages] = await Promise.all([
            this.chatRepository.getRoomOwnerId(roomId),
            this.chatRepository.listRoomMessages(roomId, limit, offset),
        ]);

        return { ownerId, messages };
    }

    async deleteMessage(actorId: string, roomId: string, messageId: string) {
        const message = await this.chatRepository.findMessage(
            roomId,
            messageId,
        );
        if (!message) {
            throw new NotFoundError("Message not found");
        }

        await this.roomAccessService.getContext(actorId, roomId);

        if (message.userId !== actorId) {
            await this.roomAccessService.assertPermission(
                actorId,
                roomId,
                "clear_chat",
            );
        }

        await this.chatRepository.deleteMessage(roomId, messageId);
    }

    async clearChat(actorId: string, roomId: string) {
        await this.roomAccessService.assertPermission(
            actorId,
            roomId,
            "clear_chat",
        );
        await this.chatRepository.clearRoomMessages(roomId);
    }
}

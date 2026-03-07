import type { IRoomRepository } from "../../../domain/repositories/IRoomRepository";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { ChatMessage } from "../../../domain/entities/ChatMessage";
import { NotFoundError, ApplicationError } from "../../errors/ApplicationError";

export interface SendChatMessageRequest {
    roomId: string;
    userId: string;
    content: string;
    skipMembershipCheck?: boolean;
}

export interface SendChatMessageResponse {
    id: string;
    roomId: string;
    userId: string;
    content: string;
    timestamp: Date;
}

export class SendChatMessageUseCase {
    constructor(
        private roomRepository: IRoomRepository,
        private userRepository: IUserRepository,
    ) {}

    async execute(
        request: SendChatMessageRequest,
    ): Promise<SendChatMessageResponse> {
        const user = await this.userRepository.findById(request.userId);
        if (!user) {
            throw new NotFoundError("User not found");
        }

        const room = await this.roomRepository.findById(request.roomId);
        if (!room) {
            throw new NotFoundError("Room not found");
        }

        if (!request.skipMembershipCheck && !room.hasUser(user.id)) {
            throw new ApplicationError(
                "User must join the room before sending a message",
            );
        }

        const message = ChatMessage.create({
            roomId: room.id,
            userId: user.id,
            content: request.content,
        });

        return {
            id: message.id,
            roomId: message.roomId,
            userId: message.userId,
            content: message.content,
            timestamp: message.timestamp,
        };
    }
}

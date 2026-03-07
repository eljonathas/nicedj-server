import type { IRoomRepository } from "../../../domain/repositories/IRoomRepository";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { NotFoundError } from "../../errors/ApplicationError";

export interface JoinRoomRequest {
    roomId: string;
    userId: string;
}

export class JoinRoomUseCase {
    constructor(
        private roomRepository: IRoomRepository,
        private userRepository: IUserRepository,
    ) {}

    async execute(request: JoinRoomRequest): Promise<void> {
        const user = await this.userRepository.findById(request.userId);
        if (!user) {
            throw new NotFoundError("User not found");
        }

        const room = await this.roomRepository.findById(request.roomId);
        if (!room) {
            throw new NotFoundError("Room not found");
        }

        // This calls the joinUser method from the Domain Entity, validating domain rules (full capacity, already joined)
        room.joinUser(user.id);

        await this.roomRepository.update(room);
    }
}

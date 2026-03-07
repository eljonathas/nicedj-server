import type { CreateRoomUseCase } from "../use-cases/rooms/CreateRoomUseCase";
import type { JoinRoomUseCase } from "../use-cases/rooms/JoinRoomUseCase";
import type { RoomQueryRepository } from "../ports/RoomQueryRepository";
import type { RoomAccessRepository } from "../ports/RoomAccessRepository";
import { NotFoundError } from "../errors/ApplicationError";
import { RoomAccessService } from "./RoomAccessService";

export class RoomService {
    constructor(
        private readonly roomQueryRepository: RoomQueryRepository,
        private readonly roomAccessService: RoomAccessService,
        private readonly roomAccessRepository: RoomAccessRepository,
        private readonly createRoomUseCase: Pick<CreateRoomUseCase, "execute">,
        private readonly joinRoomUseCase: Pick<JoinRoomUseCase, "execute">,
    ) {}

    listRooms(userId?: string | null) {
        return this.roomQueryRepository.listVisibleRooms(userId);
    }

    async getRoomBySlug(slug: string, userId?: string | null) {
        const room = await this.roomQueryRepository.findVisibleRoomBySlug(
            slug,
            userId,
        );
        if (!room) {
            throw new NotFoundError("Room not found");
        }

        return room;
    }

    async createRoom(input: {
        name: string;
        slug: string;
        description: string;
        ownerId: string;
        capacity: number;
        isPrivate?: boolean;
    }) {
        const room = await this.createRoomUseCase.execute(input);
        await this.roomAccessRepository.assignRole({
            userId: input.ownerId,
            roomId: room.id,
            role: "host",
        });

        return room;
    }

    async joinRoom(input: { roomId: string; userId: string }) {
        await this.roomAccessService.getContext(input.userId, input.roomId);
        await this.joinRoomUseCase.execute(input);
    }
}

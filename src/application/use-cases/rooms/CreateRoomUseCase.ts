import type { IRoomRepository } from "../../../domain/repositories/IRoomRepository";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository";
import { Room } from "../../../domain/entities/Room";
import { NotFoundError, ConflictError } from "../../errors/ApplicationError";

export interface CreateRoomRequest {
    name: string;
    slug: string;
    description: string;
    ownerId: string;
    capacity: number;
    isPrivate?: boolean;
}

export interface CreateRoomResponse {
    id: string;
    name: string;
    slug: string;
    ownerId: string;
}

export class CreateRoomUseCase {
    constructor(
        private roomRepository: IRoomRepository,
        private userRepository: IUserRepository,
    ) {}

    async execute(request: CreateRoomRequest): Promise<CreateRoomResponse> {
        const owner = await this.userRepository.findById(request.ownerId);
        if (!owner) {
            throw new NotFoundError("Owner user not found");
        }

        const existingRoom = await this.roomRepository.findBySlug(request.slug);
        if (existingRoom) {
            throw new ConflictError("Room slug is already in use");
        }

        const room = Room.create({
            name: request.name,
            slug: request.slug,
            description: request.description,
            ownerId: request.ownerId,
            capacity: request.capacity,
            isPrivate: request.isPrivate,
        });

        await this.roomRepository.save(room);

        return {
            id: room.id,
            name: room.name,
            slug: room.slug,
            ownerId: room.ownerId,
        };
    }
}

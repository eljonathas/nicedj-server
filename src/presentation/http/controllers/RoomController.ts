import type { Context } from 'hono';
import { CreateRoomUseCase } from '../../../application/use-cases/rooms/CreateRoomUseCase';
import { JoinRoomUseCase } from '../../../application/use-cases/rooms/JoinRoomUseCase';
import { DrizzleRoomRepository } from '../../../infra/repositories/DrizzleRoomRepository';
import { DrizzleUserRepository } from '../../../infra/repositories/DrizzleUserRepository';
import { ApplicationError, NotFoundError, ConflictError } from '../../../application/errors/ApplicationError';
import { InvalidDomainError } from '../../../domain/errors/InvalidDomainError';

export class RoomController {
    private createRoomUseCase: CreateRoomUseCase;
    private joinRoomUseCase: JoinRoomUseCase;
    private roomRepository: DrizzleRoomRepository;

    constructor() {
        this.roomRepository = new DrizzleRoomRepository();
        const userRepository = new DrizzleUserRepository();
        this.createRoomUseCase = new CreateRoomUseCase(this.roomRepository, userRepository);
        this.joinRoomUseCase = new JoinRoomUseCase(this.roomRepository, userRepository);
    }

    async list(c: Context) {
        try {
            const rooms = await this.roomRepository.findAll(50, 0);
            return c.json(rooms.map(r => ({
                id: r.id,
                name: r.name,
                slug: r.slug,
                description: r.description,
                ownerId: r.ownerId,
                capacity: r.capacity,
                isPrivate: r.isPrivate,
            })));
        } catch {
            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async getBySlug(c: Context) {
        try {
            const slug = c.req.param("slug") || "";
            const room = await this.roomRepository.findBySlug(slug);
            if (!room) {
                return c.json({ error: "Room not found" }, 404);
            }
            return c.json({
                id: room.id,
                name: room.name,
                slug: room.slug,
                description: room.description,
                ownerId: room.ownerId,
                capacity: room.capacity,
                isPrivate: room.isPrivate,
            });
        } catch {
            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async create(c: Context) {
        try {
            const userId = c.get("userId");
            const body = await c.req.json();
            const result = await this.createRoomUseCase.execute({
                name: body.name,
                slug: body.slug,
                description: body.description,
                ownerId: userId,
                capacity: body.capacity || 50,
                isPrivate: body.isPrivate || false,
            });

            return c.json(result, 201);
        } catch (error: any) {
            if (error instanceof ConflictError) {
                return c.json({ error: error.message }, 409);
            }
            if (error instanceof NotFoundError) {
                return c.json({ error: error.message }, 404);
            }
            if (error instanceof ApplicationError || error instanceof InvalidDomainError) {
                return c.json({ error: error.message }, 400);
            }
            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async join(c: Context) {
        try {
            const body = await c.req.json();
            await this.joinRoomUseCase.execute({
                roomId: body.roomId,
                userId: body.userId,
            });

            return c.json({ message: "Joined room successfully" }, 200);
        } catch (error: any) {
            if (error instanceof NotFoundError) {
                return c.json({ error: error.message }, 404);
            }
            if (error instanceof ApplicationError || error instanceof InvalidDomainError) {
                return c.json({ error: error.message }, 400);
            }
            return c.json({ error: "Internal server error" }, 500);
        }
    }
}

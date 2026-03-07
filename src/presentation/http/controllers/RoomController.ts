import type { Context } from 'hono';
import { CreateRoomUseCase } from '../../../application/use-cases/rooms/CreateRoomUseCase';
import { JoinRoomUseCase } from '../../../application/use-cases/rooms/JoinRoomUseCase';
import { DrizzleRoomRepository } from '../../../infra/repositories/DrizzleRoomRepository';
import { DrizzleUserRepository } from '../../../infra/repositories/DrizzleUserRepository';
import { db } from '../../../infra/db';
import { roomRolesTable, roomsTable, usersTable } from '../../../infra/db/schema';
import { ApplicationError, NotFoundError, ConflictError } from '../../../application/errors/ApplicationError';
import { InvalidDomainError } from '../../../domain/errors/InvalidDomainError';
import { eq } from 'drizzle-orm';

type RoomRuntimeAccessor = {
    getPublicRoomState: (roomId: string) => {
        activeUsersCount: number;
        activeUsers: Array<{ id: string; username: string; avatar: string | null }>;
        currentPlayback: {
            title: string;
            artist: string;
            thumbnailUrl: string | null;
        } | null;
    };
};

export class RoomController {
    private createRoomUseCase: CreateRoomUseCase;
    private joinRoomUseCase: JoinRoomUseCase;
    private roomRepository: DrizzleRoomRepository;

    constructor(private roomRuntime?: RoomRuntimeAccessor) {
        this.roomRepository = new DrizzleRoomRepository();
        const userRepository = new DrizzleUserRepository();
        this.createRoomUseCase = new CreateRoomUseCase(this.roomRepository, userRepository);
        this.joinRoomUseCase = new JoinRoomUseCase(this.roomRepository, userRepository);
    }

    async list(c: Context) {
        try {
            const rooms = await db
                .select({
                    id: roomsTable.id,
                    name: roomsTable.name,
                    slug: roomsTable.slug,
                    description: roomsTable.description,
                    ownerId: roomsTable.ownerId,
                    ownerUsername: usersTable.username,
                    capacity: roomsTable.capacity,
                    isPrivate: roomsTable.isPrivate,
                    queueLocked: roomsTable.queueLocked,
                })
                .from(roomsTable)
                .leftJoin(usersTable, eq(usersTable.id, roomsTable.ownerId))
                .limit(50);

            return c.json(rooms.map((room) => {
                const runtime = this.roomRuntime?.getPublicRoomState(room.id) ?? {
                    activeUsersCount: 0,
                    activeUsers: [],
                    currentPlayback: null,
                };

                return {
                    id: room.id,
                    name: room.name,
                    slug: room.slug,
                    description: room.description,
                    ownerId: room.ownerId,
                    ownerUsername: room.ownerUsername ?? 'host',
                    capacity: room.capacity,
                    isPrivate: room.isPrivate,
                    queueLocked: room.queueLocked,
                    activeUsersCount: runtime.activeUsersCount,
                    activeUsers: runtime.activeUsers,
                    currentPlayback: runtime.currentPlayback,
                };
            }));
        } catch {
            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async getBySlug(c: Context) {
        try {
            const slug = c.req.param("slug") || "";
            const rooms = await db
                .select({
                    id: roomsTable.id,
                    name: roomsTable.name,
                    slug: roomsTable.slug,
                    description: roomsTable.description,
                    ownerId: roomsTable.ownerId,
                    ownerUsername: usersTable.username,
                    capacity: roomsTable.capacity,
                    isPrivate: roomsTable.isPrivate,
                    queueLocked: roomsTable.queueLocked,
                })
                .from(roomsTable)
                .leftJoin(usersTable, eq(usersTable.id, roomsTable.ownerId))
                .where(eq(roomsTable.slug, slug));
            const room = rooms[0];
            if (!room) {
                return c.json({ error: "Room not found" }, 404);
            }
            return c.json({
                id: room.id,
                name: room.name,
                slug: room.slug,
                description: room.description,
                ownerId: room.ownerId,
                ownerUsername: room.ownerUsername ?? 'host',
                capacity: room.capacity,
                isPrivate: room.isPrivate,
                queueLocked: room.queueLocked,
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

            await db.insert(roomRolesTable).values({
                id: crypto.randomUUID(),
                userId,
                roomId: result.id,
                role: 'host',
            }).onConflictDoNothing();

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

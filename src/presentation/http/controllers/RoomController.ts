import type { Context } from 'hono';
import { ApplicationError, NotFoundError, ConflictError } from '../../../application/errors/ApplicationError';
import { RoomAccessError } from '../../../application/services/RoomAccessService';
import { RoomService } from '../../../application/services/RoomService';
import { InvalidDomainError } from '../../../domain/errors/InvalidDomainError';
import { resolveAuthenticatedUser } from '../middleware/authMiddleware';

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
    constructor(
        private readonly roomService: RoomService,
        private readonly roomRuntime?: RoomRuntimeAccessor
    ) { }

    async list(c: Context) {
        try {
            const requestUser = await resolveAuthenticatedUser(c);
            const rooms = await this.roomService.listRooms(requestUser?.userId);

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
            const requestUser = await resolveAuthenticatedUser(c);
            const room = await this.roomService.getRoomBySlug(slug, requestUser?.userId);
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
        } catch (error) {
            if (error instanceof NotFoundError) {
                return c.json({ error: error.message }, 404);
            }

            return c.json({ error: "Internal server error" }, 500);
        }
    }

    async create(c: Context) {
        try {
            const userId = c.get("userId");
            const body = await c.req.json();
            const result = await this.roomService.createRoom({
                name: body.name,
                slug: body.slug,
                description: body.description,
                ownerId: userId,
                capacity: body.capacity || 50,
                isPrivate: body.isPrivate || false,
            });

            return c.json(result, 201);
        } catch (error: any) {
            if (error instanceof RoomAccessError) {
                return c.json({ error: error.message }, error.status);
            }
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
            const userId = c.get("userId") as string;
            const body = await c.req.json();
            await this.roomService.joinRoom({
                roomId: body.roomId,
                userId,
            });

            return c.json({ message: "Joined room successfully" }, 200);
        } catch (error: any) {
            if (error instanceof RoomAccessError) {
                return c.json({ error: error.message }, error.status);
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
}

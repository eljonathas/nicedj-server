import type { Context } from "hono";
import {
    ApplicationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
} from "../../../application/errors/ApplicationError";
import { RoomAccessError } from "../../../application/services/RoomAccessService";
import { RoomManagementService } from "../../../application/services/RoomManagementService";

type RoomRealtimeBridge = {
    syncRoomSnapshot?: (roomId: string) => Promise<void>;
    syncUserPresence?: (roomId: string, userId: string) => Promise<void>;
    enforceQueueRestriction?: (roomId: string, userId: string) => Promise<void>;
};

export class RoomManagementController {
    constructor(
        private readonly roomManagementService: RoomManagementService,
        private readonly realtime?: RoomRealtimeBridge,
    ) {}

    async getOverview(c: Context) {
        try {
            const userId = c.get("userId") as string;
            const roomId = c.req.param("roomId") || "";
            return c.json(
                await this.roomManagementService.getOverview(userId, roomId),
            );
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async getAuditLogs(c: Context) {
        try {
            const userId = c.get("userId") as string;
            const roomId = c.req.param("roomId") || "";
            const limit = Number(c.req.query("limit") || "30");
            return c.json({
                logs: await this.roomManagementService.getAuditLogs(
                    userId,
                    roomId,
                    limit,
                ),
            });
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async updateSettings(c: Context) {
        try {
            const userId = c.get("userId") as string;
            const roomId = c.req.param("roomId") || "";
            const body = await c.req.json();
            const room = await this.roomManagementService.updateSettings(
                userId,
                roomId,
                {
                    name: body.name,
                    description: body.description,
                    queueLocked: Boolean(body.queueLocked),
                },
            );

            await this.realtime?.syncRoomSnapshot?.(roomId);

            return c.json({ room });
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async setRole(c: Context) {
        try {
            const userId = c.get("userId") as string;
            const roomId = c.req.param("roomId") || "";
            const targetUserId = c.req.param("userId") || "";
            const body = await c.req.json();
            const result = await this.roomManagementService.setRole(
                userId,
                roomId,
                targetUserId,
                body.role,
            );

            await this.realtime?.syncUserPresence?.(roomId, targetUserId);

            return c.json(result);
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async setQueueAccess(c: Context) {
        try {
            const userId = c.get("userId") as string;
            const roomId = c.req.param("roomId") || "";
            const targetUserId = c.req.param("userId") || "";
            const body = await c.req.json();
            const result = await this.roomManagementService.setQueueRestriction(
                userId,
                roomId,
                targetUserId,
                Boolean(body.blocked),
            );

            if (result.blocked) {
                await this.realtime?.enforceQueueRestriction?.(
                    roomId,
                    targetUserId,
                );
            }

            return c.json(result);
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async createEmoji(c: Context) {
        try {
            const userId = c.get("userId") as string;
            const roomId = c.req.param("roomId") || "";
            const body = await c.req.json();

            return c.json(
                await this.roomManagementService.createCustomEmoji(
                    userId,
                    roomId,
                    {
                        shortcode: body.shortcode,
                        imageUrl: body.imageUrl,
                    },
                ),
                201,
            );
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async deleteEmoji(c: Context) {
        try {
            const userId = c.get("userId") as string;
            const roomId = c.req.param("roomId") || "";
            const emojiId = c.req.param("emojiId") || "";

            return c.json(
                await this.roomManagementService.deleteCustomEmoji(
                    userId,
                    roomId,
                    emojiId,
                ),
            );
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    private handleError(c: Context, error: unknown) {
        if (error instanceof RoomAccessError) {
            return c.json({ error: error.message }, error.status);
        }
        if (error instanceof ForbiddenError) {
            return c.json({ error: error.message }, 403);
        }
        if (error instanceof ConflictError) {
            return c.json({ error: error.message }, 409);
        }
        if (error instanceof NotFoundError) {
            return c.json({ error: error.message }, 404);
        }
        if (error instanceof ApplicationError) {
            return c.json({ error: error.message }, 400);
        }

        return c.json({ error: "Internal server error" }, 500);
    }
}

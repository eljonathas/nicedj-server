import type { Context } from "hono";
import { ApplicationError, NotFoundError } from "../../../application/errors/ApplicationError";
import { PlaylistService } from "../../../application/services/PlaylistService";

export class PlaylistController {
    constructor(private readonly playlistService: PlaylistService) { }

    async list(c: Context) {
        const userId = c.get("userId") as string;
        return c.json(await this.playlistService.list(userId));
    }

    async create(c: Context) {
        const userId = c.get("userId") as string;
        const body = await c.req.json<{ name?: string }>();

        try {
            return c.json(await this.playlistService.create(userId, body), 201);
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async update(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";
        const body = await c.req.json<{ name?: string; isActive?: boolean }>();

        try {
            await this.playlistService.update(userId, playlistId, body);
            return c.json({ success: true });
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async remove(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";

        try {
            await this.playlistService.remove(userId, playlistId);
            return c.json({ success: true });
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async getTracks(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";

        try {
            return c.json(await this.playlistService.getTracks(userId, playlistId));
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async addTrack(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";
        const body = await c.req.json<{
            url?: string;
            sourceId?: string;
            source?: string;
            title?: string;
            artist?: string;
            durationMs?: number | null;
            thumbnailUrl?: string;
        }>();

        try {
            return c.json(await this.playlistService.addTrack(userId, playlistId, body), 201);
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async removeTrack(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";
        const trackId = c.req.param("trackId") || "";

        try {
            await this.playlistService.removeTrack(userId, playlistId, trackId);
            return c.json({ success: true });
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async reorderTracks(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";
        const body = await c.req.json<{ trackIds: string[] }>();

        try {
            await this.playlistService.reorderTracks(userId, playlistId, body.trackIds);
            return c.json({ success: true });
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    private handleError(c: Context, error: unknown) {
        if (error instanceof NotFoundError) {
            return c.json({ error: error.message }, 404);
        }

        if (error instanceof ApplicationError) {
            return c.json({ error: error.message }, this.getMediaErrorStatus(error));
        }

        if (error instanceof Error) {
            return c.json({ error: error.message || "Invalid media URL" }, this.getMediaErrorStatus(error));
        }

        return c.json({ error: "Internal server error" }, 500);
    }

    private getMediaErrorStatus(error: Error) {
        if (error.message.includes("timed out")) {
            return 504;
        }

        if (error.message.includes("Could not reach")) {
            return 502;
        }

        return 400;
    }
}

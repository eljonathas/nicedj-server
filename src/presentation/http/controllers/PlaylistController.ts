import type { Context } from "hono";
import {
    ApplicationError,
    ConflictError,
    NotFoundError,
} from "../../../application/errors/ApplicationError";
import { PlaylistService } from "../../../application/services/PlaylistService";
import { SpotifyPlaylistImportService } from "../../../application/services/SpotifyPlaylistImportService";
import { InvalidDomainError } from "../../../domain/errors/InvalidDomainError";

export class PlaylistController {
    constructor(
        private readonly playlistService: PlaylistService,
        private readonly spotifyPlaylistImportService: SpotifyPlaylistImportService,
    ) { }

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

    async startSpotifyImport(c: Context) {
        const userId = c.get("userId") as string;
        const requestId = c.get("requestId") as string | undefined;
        const body = await c.req.json<{ url?: string }>();
        const input = requestId
            ? { url: body.url, requestId }
            : { url: body.url };

        try {
            const job = await this.spotifyPlaylistImportService.startImport(
                userId,
                input,
            );
            return c.json(this.presentImportJob(job), 202);
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async listSpotifyImports(c: Context) {
        const userId = c.get("userId") as string;

        try {
            const jobs = await this.spotifyPlaylistImportService.listJobs(userId);
            return c.json(jobs.map((job) => this.presentImportJob(job)));
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async getSpotifyImport(c: Context) {
        const userId = c.get("userId") as string;
        const jobId = c.req.param("jobId") || "";

        try {
            const job = await this.spotifyPlaylistImportService.getJob(
                userId,
                jobId,
            );
            return c.json(this.presentImportJob(job));
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    async cancelSpotifyImport(c: Context) {
        const userId = c.get("userId") as string;
        const jobId = c.req.param("jobId") || "";
        const requestId = c.get("requestId") as string | undefined;

        try {
            const job = requestId
                ? await this.spotifyPlaylistImportService.cancelJob(
                      userId,
                      jobId,
                      { requestId },
                  )
                : await this.spotifyPlaylistImportService.cancelJob(
                      userId,
                      jobId,
                  );
            return c.json(this.presentImportJob(job), 202);
        } catch (error) {
            return this.handleError(c, error);
        }
    }

    private handleError(c: Context, error: unknown) {
        if (error instanceof NotFoundError) {
            return c.json({ error: error.message }, 404);
        }

        if (error instanceof ConflictError) {
            return c.json({ error: error.message }, 409);
        }

        if (error instanceof ApplicationError) {
            return c.json({ error: error.message }, this.getMediaErrorStatus(error));
        }

        if (error instanceof InvalidDomainError) {
            return c.json({ error: error.message }, this.getMediaErrorStatus(error));
        }

        if (error instanceof Error) {
            return c.json({ error: error.message || "Invalid media URL" }, this.getMediaErrorStatus(error));
        }

        return c.json({ error: "Internal server error" }, 500);
    }

    private getMediaErrorStatus(error: Error) {
        if (
            error.message.includes("SPOTIFY_CLIENT_ID") ||
            error.message.includes("SPOTIFY_CLIENT_SECRET")
        ) {
            return 500;
        }

        if (error.message.includes("timed out")) {
            return 504;
        }

        if (
            error.message.includes("Could not reach") ||
            error.message.includes("API do Spotify")
        ) {
            return 502;
        }

        return 400;
    }

    private presentImportJob(
        job: Awaited<ReturnType<SpotifyPlaylistImportService["startImport"]>>,
    ) {
        return {
            id: job.id,
            status: job.status,
            sourceUrl: job.sourceUrl,
            spotifyPlaylistId: job.spotifyPlaylistId,
            spotifyPlaylistName: job.spotifyPlaylistName,
            playlistId: job.playlistId,
            playlistName: job.playlistName,
            sourceTotalTracks: job.sourceTotalTracks,
            totalTracks: job.totalTracks,
            processedTracks: job.processedTracks,
            importedTracks: job.importedTracks,
            duplicateTracks: job.duplicateTracks,
            unresolvedTracks: job.unresolvedTracks,
            failedTracks: job.failedTracks,
            budgetExhaustedTracks: job.budgetExhaustedTracks,
            youtubeLookupsUsed: job.youtubeLookupsUsed,
            maxTrackCount: job.maxTrackCount,
            maxYouTubeLookups: job.maxYouTubeLookups,
            maxConcurrentImports: job.maxConcurrentImports,
            truncated: job.truncated,
            cancelRequested: job.cancelRequested,
            error: job.error,
            createdAt: job.createdAt,
            startedAt: job.startedAt,
            finishedAt: job.finishedAt,
            items: job.items,
        };
    }
}

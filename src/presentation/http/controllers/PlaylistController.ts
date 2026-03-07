import type { Context } from "hono";
import { db } from "../../../infra/db";
import { playlistsTable, playlistTracksTable, tracksTable } from "../../../infra/db/schema";
import { eq, and, asc } from "drizzle-orm";
import { MediaResolverService } from "../../../infra/media/MediaResolverService";
import { DrizzleUserRepository } from "../../../infra/repositories/DrizzleUserRepository";
import { getPlaylistTrackXpOptions } from "../../../application/services/ProgressionPolicy";
import { ProgressionService } from "../../../application/services/ProgressionService";

export class PlaylistController {
    private mediaResolver = new MediaResolverService();
    private progressionService = new ProgressionService(new DrizzleUserRepository());

    async list(c: Context) {
        const userId = c.get("userId") as string;
        const playlists = await db
            .select()
            .from(playlistsTable)
            .where(eq(playlistsTable.userId, userId));

        return c.json(playlists);
    }

    async create(c: Context) {
        const userId = c.get("userId") as string;
        const { name } = await c.req.json<{ name: string }>();

        if (!name?.trim()) {
            return c.json({ error: "Name is required" }, 400);
        }

        const id = crypto.randomUUID();
        const existingPlaylists = await db
            .select()
            .from(playlistsTable)
            .where(eq(playlistsTable.userId, userId));

        await db.insert(playlistsTable).values({
            id,
            userId,
            name: name.trim(),
            isActive: existingPlaylists.length === 0,
        });

        return c.json({ id, name: name.trim(), isActive: existingPlaylists.length === 0 }, 201);
    }

    async update(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";
        const body = await c.req.json<{ name?: string; isActive?: boolean }>();

        const existing = await db
            .select()
            .from(playlistsTable)
            .where(and(eq(playlistsTable.id, playlistId), eq(playlistsTable.userId, userId)));

        if (existing.length === 0) {
            return c.json({ error: "Playlist not found" }, 404);
        }

        const updates: Record<string, any> = { updatedAt: new Date() };
        if (body.name !== undefined) updates.name = body.name.trim();

        if (body.isActive === true) {
            await db
                .update(playlistsTable)
                .set({ isActive: false })
                .where(eq(playlistsTable.userId, userId));
            updates.isActive = true;
        }

        await db.update(playlistsTable).set(updates).where(eq(playlistsTable.id, playlistId));

        return c.json({ success: true });
    }

    async remove(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";

        const existing = await db
            .select()
            .from(playlistsTable)
            .where(and(eq(playlistsTable.id, playlistId), eq(playlistsTable.userId, userId)));

        if (existing.length === 0) {
            return c.json({ error: "Playlist not found" }, 404);
        }

        await db.delete(playlistTracksTable).where(eq(playlistTracksTable.playlistId, playlistId));
        await db.delete(playlistsTable).where(eq(playlistsTable.id, playlistId));

        return c.json({ success: true });
    }

    async getTracks(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";

        const existing = await db
            .select()
            .from(playlistsTable)
            .where(and(eq(playlistsTable.id, playlistId), eq(playlistsTable.userId, userId)));

        if (existing.length === 0) {
            return c.json({ error: "Playlist not found" }, 404);
        }

        const tracks = await db
            .select({
                id: tracksTable.id,
                sourceId: tracksTable.sourceId,
                source: tracksTable.source,
                title: tracksTable.title,
                artist: tracksTable.artist,
                durationMs: tracksTable.durationMs,
                thumbnailUrl: tracksTable.thumbnailUrl,
                position: playlistTracksTable.position,
            })
            .from(playlistTracksTable)
            .innerJoin(tracksTable, eq(playlistTracksTable.trackId, tracksTable.id))
            .where(eq(playlistTracksTable.playlistId, playlistId))
            .orderBy(asc(playlistTracksTable.position));

        void this.refreshLegacyYouTubeMetadata(tracks).catch(() => {});

        return c.json(tracks);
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

        const playlist = await this.getOwnedPlaylist(userId, playlistId);
        if (!playlist) {
            return c.json({ error: "Playlist not found" }, 404);
        }

        let track = null;

        if (body.url?.trim()) {
            try {
                track = await this.mediaResolver.resolveUrl(body.url.trim());
            } catch (error: any) {
                if (error instanceof Error) {
                    return c.json({ error: error.message || "Invalid media URL" }, this.getMediaErrorStatus(error));
                }

                return c.json({ error: "Invalid media URL" }, 400);
            }
        }

        if (!track && body.source === "youtube" && body.sourceId?.trim()) {
            try {
                track = await this.mediaResolver.resolveYouTubeId(body.sourceId.trim());
            } catch (error: any) {
                if (error instanceof Error) {
                    return c.json({ error: error.message || "Invalid YouTube video" }, this.getMediaErrorStatus(error));
                }

                return c.json({ error: "Invalid YouTube video" }, 400);
            }
        }

        if (
            !track &&
            (!body.sourceId?.trim() || !body.source || !body.title?.trim() || !body.artist?.trim() || !body.durationMs || body.durationMs <= 0)
        ) {
            return c.json({ error: "Track payload is invalid" }, 400);
        }

        const trackId = crypto.randomUUID();
        const nextTrack = {
            id: trackId,
            sourceId: track?.sourceId ?? body.sourceId!.trim(),
            source: track?.source ?? body.source,
            title: track?.title ?? body.title.trim(),
            artist: track?.artist ?? body.artist.trim(),
            durationMs: track?.durationMs ?? body.durationMs!,
            thumbnailUrl: track?.thumbnailUrl ?? body.thumbnailUrl ?? null,
        };

        await db.insert(tracksTable).values({
            ...nextTrack,
        });

        const currentTracks = await db
            .select()
            .from(playlistTracksTable)
            .where(eq(playlistTracksTable.playlistId, playlistId));

        const position = currentTracks.length;

        await db.insert(playlistTracksTable).values({
            id: crypto.randomUUID(),
            playlistId,
            trackId,
            position,
        });

        const progression = await this.progressionService.awardXp(
            userId,
            "playlist_track_added",
            getPlaylistTrackXpOptions({
                source: nextTrack.source,
                sourceId: nextTrack.sourceId,
            })
        );

        return c.json({ track: { ...nextTrack, position }, progression }, 201);
    }

    async removeTrack(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";
        const trackId = c.req.param("trackId") || "";

        const playlist = await this.getOwnedPlaylist(userId, playlistId);
        if (!playlist) {
            return c.json({ error: "Playlist not found" }, 404);
        }

        await db
            .delete(playlistTracksTable)
            .where(
                and(
                    eq(playlistTracksTable.playlistId, playlistId),
                    eq(playlistTracksTable.trackId, trackId)
                )
            );

        await this.normalizeTrackPositions(playlistId);

        return c.json({ success: true });
    }

    async reorderTracks(c: Context) {
        const userId = c.get("userId") as string;
        const playlistId = c.req.param("id") || "";
        const body = await c.req.json<{ trackIds: string[] }>();

        const playlist = await this.getOwnedPlaylist(userId, playlistId);
        if (!playlist) {
            return c.json({ error: "Playlist not found" }, 404);
        }

        if (!Array.isArray(body.trackIds) || body.trackIds.length === 0) {
            return c.json({ error: "trackIds is required" }, 400);
        }

        const currentTracks = await db
            .select({
                id: playlistTracksTable.id,
                trackId: playlistTracksTable.trackId,
            })
            .from(playlistTracksTable)
            .where(eq(playlistTracksTable.playlistId, playlistId))
            .orderBy(asc(playlistTracksTable.position));

        if (currentTracks.length !== body.trackIds.length) {
            return c.json({ error: "trackIds length does not match playlist size" }, 400);
        }

        const currentIds = currentTracks.map((track) => track.trackId).sort();
        const nextIds = [...body.trackIds].sort();
        const hasSameTrackSet = currentIds.every((trackId, index) => trackId === nextIds[index]);

        if (!hasSameTrackSet) {
            return c.json({ error: "trackIds must match the playlist tracks" }, 400);
        }

        const trackEntryById = new Map(currentTracks.map((track) => [track.trackId, track.id]));

        for (const [position, trackId] of body.trackIds.entries()) {
            const entryId = trackEntryById.get(trackId);
            if (!entryId) continue;

            await db
                .update(playlistTracksTable)
                .set({ position })
                .where(eq(playlistTracksTable.id, entryId));
        }

        return c.json({ success: true });
    }

    private async getOwnedPlaylist(userId: string, playlistId: string) {
        const playlists = await db
            .select()
            .from(playlistsTable)
            .where(and(eq(playlistsTable.id, playlistId), eq(playlistsTable.userId, userId)));

        return playlists[0] ?? null;
    }

    private async normalizeTrackPositions(playlistId: string) {
        const tracks = await db
            .select({
                id: playlistTracksTable.id,
            })
            .from(playlistTracksTable)
            .where(eq(playlistTracksTable.playlistId, playlistId))
            .orderBy(asc(playlistTracksTable.position));

        for (const [position, track] of tracks.entries()) {
            await db
                .update(playlistTracksTable)
                .set({ position })
                .where(eq(playlistTracksTable.id, track.id));
        }
    }

    private async refreshLegacyYouTubeMetadata<
        T extends {
            id: string;
            sourceId: string;
            source: string;
            title: string;
            artist: string;
            durationMs: number;
            thumbnailUrl: string | null;
        },
    >(tracks: T[]): Promise<T[]> {
        const nextTracks: T[] = [];

        for (const track of tracks) {
            if (!this.isLegacyMockTrack(track)) {
                nextTracks.push(track);
                continue;
            }

            const refreshedTrack = await this.mediaResolver.resolveYouTubeId(track.sourceId);

            await db
                .update(tracksTable)
                .set({
                    title: refreshedTrack.title,
                    artist: refreshedTrack.artist,
                    durationMs: refreshedTrack.durationMs,
                    thumbnailUrl: refreshedTrack.thumbnailUrl,
                })
                .where(eq(tracksTable.id, track.id));

            nextTracks.push({
                ...track,
                title: refreshedTrack.title,
                artist: refreshedTrack.artist,
                durationMs: refreshedTrack.durationMs,
                thumbnailUrl: refreshedTrack.thumbnailUrl,
            });
        }

        return nextTracks;
    }

    private isLegacyMockTrack(track: { source: string; title: string; artist: string }) {
        return (
            track.source === "youtube" &&
            (track.title.includes("Mocked API") || track.artist.includes("Mocked"))
        );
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

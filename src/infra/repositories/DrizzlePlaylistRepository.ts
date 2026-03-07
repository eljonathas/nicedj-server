import { and, asc, eq } from "drizzle-orm";
import type { PlaylistRepository } from "../../application/ports/PlaylistRepository";
import { db } from "../db";
import { playlistsTable, playlistTracksTable, tracksTable } from "../db/schema";

export class DrizzlePlaylistRepository implements PlaylistRepository {
    listByUserId(userId: string) {
        return db
            .select()
            .from(playlistsTable)
            .where(eq(playlistsTable.userId, userId));
    }

    async countByUserId(userId: string) {
        const playlists = await db
            .select({ id: playlistsTable.id })
            .from(playlistsTable)
            .where(eq(playlistsTable.userId, userId));

        return playlists.length;
    }

    createPlaylist(input: Parameters<PlaylistRepository["createPlaylist"]>[0]) {
        return db.insert(playlistsTable).values(input).then(() => { });
    }

    async findOwnedPlaylist(userId: string, playlistId: string) {
        const playlists = await db
            .select()
            .from(playlistsTable)
            .where(and(eq(playlistsTable.id, playlistId), eq(playlistsTable.userId, userId)));

        return playlists[0] ?? null;
    }

    deactivateAll(userId: string) {
        return db
            .update(playlistsTable)
            .set({ isActive: false })
            .where(eq(playlistsTable.userId, userId))
            .then(() => { });
    }

    updatePlaylist(playlistId: string, updates: Parameters<PlaylistRepository["updatePlaylist"]>[1]) {
        return db.update(playlistsTable).set(updates).where(eq(playlistsTable.id, playlistId)).then(() => { });
    }

    deletePlaylistTracks(playlistId: string) {
        return db.delete(playlistTracksTable).where(eq(playlistTracksTable.playlistId, playlistId)).then(() => { });
    }

    deletePlaylist(playlistId: string) {
        return db.delete(playlistsTable).where(eq(playlistsTable.id, playlistId)).then(() => { });
    }

    listTracks(playlistId: string) {
        return db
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
    }

    createTrack(input: Parameters<PlaylistRepository["createTrack"]>[0]) {
        return db.insert(tracksTable).values(input).then(() => { });
    }

    listTrackEntries(playlistId: string) {
        return db
            .select({
                id: playlistTracksTable.id,
                trackId: playlistTracksTable.trackId,
            })
            .from(playlistTracksTable)
            .where(eq(playlistTracksTable.playlistId, playlistId))
            .orderBy(asc(playlistTracksTable.position));
    }

    addTrackToPlaylist(input: Parameters<PlaylistRepository["addTrackToPlaylist"]>[0]) {
        return db.insert(playlistTracksTable).values(input).then(() => { });
    }

    deleteTrackFromPlaylist(playlistId: string, trackId: string) {
        return db
            .delete(playlistTracksTable)
            .where(and(eq(playlistTracksTable.playlistId, playlistId), eq(playlistTracksTable.trackId, trackId)))
            .then(() => { });
    }

    async updateTrackPositions(entries: Array<{ id: string; position: number }>) {
        for (const entry of entries) {
            await db
                .update(playlistTracksTable)
                .set({ position: entry.position })
                .where(eq(playlistTracksTable.id, entry.id));
        }
    }

    updateTrackMetadata(trackId: string, input: Parameters<PlaylistRepository["updateTrackMetadata"]>[1]) {
        return db
            .update(tracksTable)
            .set(input)
            .where(eq(tracksTable.id, trackId))
            .then(() => { });
    }
}

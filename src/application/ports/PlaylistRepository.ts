export type PlaylistRecord = {
    id: string;
    userId: string;
    name: string;
    isActive: boolean;
};

export type PlaylistTrackRecord = {
    id: string;
    sourceId: string;
    source: string;
    title: string;
    artist: string;
    durationMs: number;
    thumbnailUrl: string | null;
    position: number;
};

export type PlaylistTrackEntry = {
    id: string;
    trackId: string;
};

export interface PlaylistRepository {
    listByUserId(userId: string): Promise<PlaylistRecord[]>;
    countByUserId(userId: string): Promise<number>;
    createPlaylist(input: PlaylistRecord): Promise<void>;
    findOwnedPlaylist(
        userId: string,
        playlistId: string,
    ): Promise<PlaylistRecord | null>;
    deactivateAll(userId: string): Promise<void>;
    updatePlaylist(
        playlistId: string,
        updates: Partial<Pick<PlaylistRecord, "name" | "isActive">> & {
            updatedAt: Date;
        },
    ): Promise<void>;
    deletePlaylistTracks(playlistId: string): Promise<void>;
    deletePlaylist(playlistId: string): Promise<void>;
    listTracks(playlistId: string): Promise<PlaylistTrackRecord[]>;
    createTrack(input: Omit<PlaylistTrackRecord, "position">): Promise<void>;
    listTrackEntries(playlistId: string): Promise<PlaylistTrackEntry[]>;
    addTrackToPlaylist(input: {
        id: string;
        playlistId: string;
        trackId: string;
        position: number;
    }): Promise<void>;
    deleteTrackFromPlaylist(playlistId: string, trackId: string): Promise<void>;
    updateTrackPositions(
        entries: Array<{ id: string; position: number }>,
    ): Promise<void>;
    updateTrackMetadata(
        trackId: string,
        input: Pick<
            PlaylistTrackRecord,
            "title" | "artist" | "durationMs" | "thumbnailUrl"
        >,
    ): Promise<void>;
}

export type SpotifyImportJobStatus =
    | "queued"
    | "running"
    | "completed"
    | "partial"
    | "failed"
    | "cancelled";

export type SpotifyImportItemStatus =
    | "imported"
    | "duplicate"
    | "unresolved"
    | "failed"
    | "budget_exhausted";

export type SpotifyImportItemRecord = {
    index: number;
    spotifyTrackId: string | null;
    title: string;
    artists: string[];
    durationMs: number;
    status: SpotifyImportItemStatus;
    message: string | null;
    matchedSourceId: string | null;
    matchedTitle: string | null;
    matchedArtist: string | null;
};

export type SpotifyImportJobRecord = {
    id: string;
    userId: string;
    status: SpotifyImportJobStatus;
    sourceUrl: string;
    spotifyPlaylistId: string | null;
    spotifyPlaylistName: string | null;
    playlistId: string | null;
    playlistName: string | null;
    sourceTotalTracks: number;
    totalTracks: number;
    processedTracks: number;
    importedTracks: number;
    duplicateTracks: number;
    unresolvedTracks: number;
    failedTracks: number;
    budgetExhaustedTracks: number;
    youtubeLookupsUsed: number;
    maxTrackCount: number;
    maxYouTubeLookups: number;
    maxConcurrentImports: number;
    truncated: boolean;
    cancelRequested: boolean;
    error: string | null;
    createdAt: Date;
    startedAt: Date | null;
    finishedAt: Date | null;
    items: SpotifyImportItemRecord[];
};

export type CachedSpotifyImportMatch = {
    sourceId: string;
    title: string;
    artist: string;
    thumbnailUrl: string | null;
};

export interface SpotifyImportJobStore {
    tryAcquireUserImportSlot(
        userId: string,
        concurrencyLimit: number,
    ): Promise<boolean>;
    releaseUserImportSlot(userId: string): Promise<void>;
    saveJob(job: SpotifyImportJobRecord): Promise<void>;
    getJob(jobId: string): Promise<SpotifyImportJobRecord | null>;
    listJobsByUserId(
        userId: string,
        limit: number,
    ): Promise<SpotifyImportJobRecord[]>;
    getCachedMatch(cacheKey: string): Promise<CachedSpotifyImportMatch | null>;
    setCachedMatch(
        cacheKey: string,
        match: CachedSpotifyImportMatch,
    ): Promise<void>;
}

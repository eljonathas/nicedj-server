export type MediaSearchResult = {
    sourceId: string;
    source: string;
    title: string;
    artist: string;
    thumbnailUrl: string | null;
};

export type ResolvedTrack = MediaSearchResult & {
    durationMs: number;
};

export interface MediaSearchGateway {
    searchYouTube(query: string, limit: number): Promise<MediaSearchResult[]>;
    resolveUrl(url: string): Promise<ResolvedTrack>;
    resolveYouTubeId(sourceId: string): Promise<ResolvedTrack>;
}

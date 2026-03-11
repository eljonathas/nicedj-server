export type SpotifyPlaylistTrack = {
    id: string | null;
    title: string;
    artists: string[];
    durationMs: number;
};

export type SpotifyPlaylistSnapshot = {
    id: string;
    name: string;
    totalTracks: number;
    tracks: SpotifyPlaylistTrack[];
};

export interface SpotifyPlaylistGateway {
    fetchPlaylist(input: {
        url: string;
        maxTracks: number;
        jobId?: string;
    }): Promise<SpotifyPlaylistSnapshot>;
}

import { beforeEach, describe, expect, it } from "bun:test";
import { ApplicationError } from "../../application/errors/ApplicationError";
import { SpotifyPlaylistGatewayService } from "./SpotifyPlaylistGatewayService";

describe("SpotifyPlaylistGatewayService", () => {
    beforeEach(() => {
        process.env.SPOTIFY_CLIENT_ID = "spotify-client-id";
        process.env.SPOTIFY_CLIENT_SECRET = "spotify-client-secret";
        process.env.SPOTIFY_MARKETS = "BR,US";
    });

    it("rejects invalid Spotify playlist URLs", async () => {
        const service = new SpotifyPlaylistGatewayService(mockFetch([]));

        await expect(
            service.fetchPlaylist({
                url: "https://example.com/not-spotify",
                maxTracks: 10,
            }),
        ).rejects.toThrow(ApplicationError);
    });

    it("fetches playlist metadata and filters duplicated unsupported tracks", async () => {
        const requests: string[] = [];
        const service = new SpotifyPlaylistGatewayService(mockFetch([
            {
                access_token: "spotify-token",
                expires_in: 3600,
            },
            {
                id: "spotify-playlist-1",
                name: "My Spotify Playlist",
                tracks: {
                    total: 4,
                },
            },
            {
                items: [
                    {
                        track: {
                            id: "track-1",
                            name: "Track One",
                            duration_ms: 180000,
                            type: "track",
                            artists: [{ name: "Artist One" }],
                        },
                    },
                    {
                        track: {
                            id: "track-1",
                            name: "Track One",
                            duration_ms: 180000,
                            type: "track",
                            artists: [{ name: "Artist One" }],
                        },
                    },
                    {
                        track: {
                            id: "local-track",
                            name: "Local Song",
                            duration_ms: 180000,
                            type: "track",
                            is_local: true,
                            artists: [{ name: "Local Artist" }],
                        },
                    },
                    {
                        track: {
                            id: "episode-1",
                            name: "Podcast Episode",
                            duration_ms: 180000,
                            type: "episode",
                            artists: [{ name: "Podcast" }],
                        },
                    },
                ],
                next: null,
            },
        ], requests));

        const playlist = await service.fetchPlaylist({
            url: "https://open.spotify.com/playlist/1234567890123456789012?si=abc",
            maxTracks: 50,
        });

        expect(playlist.id).toBe("spotify-playlist-1");
        expect(playlist.name).toBe("My Spotify Playlist");
        expect(playlist.totalTracks).toBe(4);
        expect(playlist.tracks).toHaveLength(1);
        expect(playlist.tracks[0]).toEqual({
            id: "track-1",
            title: "Track One",
            artists: ["Artist One"],
            durationMs: 180000,
        });
        expect(requests[1]).toContain("market=BR");
        expect(requests[2]).toContain("/items?");
    });

    it("retries with the next configured market when the first market is unavailable", async () => {
        const requests: string[] = [];
        const service = new SpotifyPlaylistGatewayService(mockFetch([
            {
                access_token: "spotify-token",
                expires_in: 3600,
            },
            {
                status: 404,
                body: { error: { status: 404, message: "Not found" } },
            },
            {
                id: "spotify-playlist-1",
                name: "Fallback Playlist",
                tracks: {
                    total: 1,
                },
            },
            {
                items: [
                    {
                        track: {
                            id: "track-1",
                            name: "Track One",
                            duration_ms: 180000,
                            type: "track",
                            artists: [{ name: "Artist One" }],
                        },
                    },
                ],
                next: null,
            },
        ], requests));

        const playlist = await service.fetchPlaylist({
            url: "https://open.spotify.com/playlist/1234567890123456789012",
            maxTracks: 50,
        });

        expect(playlist.name).toBe("Fallback Playlist");
        expect(requests[1]).toContain("market=BR");
        expect(requests[2]).toContain("market=US");
    });
});

function mockFetch(
    payloads: Array<unknown | { status: number; body: unknown }>,
    requests: string[] = [],
): typeof fetch {
    let index = 0;

    return (async (input: string | URL | Request) => {
        requests.push(String(input));
        const payload = payloads[index] ?? payloads[payloads.length - 1] ?? {};
        index += 1;

        const status =
            typeof payload === "object" &&
            payload !== null &&
            "status" in payload &&
            typeof payload.status === "number"
                ? payload.status
                : 200;
        const body =
            typeof payload === "object" &&
            payload !== null &&
            "body" in payload
                ? payload.body
                : payload;

        return new Response(JSON.stringify(body), {
            status,
            headers: {
                "Content-Type": "application/json",
            },
        });
    }) as unknown as typeof fetch;
}

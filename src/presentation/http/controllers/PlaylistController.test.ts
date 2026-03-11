import { beforeEach, describe, expect, it, mock } from "bun:test";
import { Hono } from "hono";
import { PlaylistController } from "./PlaylistController";

describe("PlaylistController", () => {
    let app: Hono;
    let controller: PlaylistController;
    let spotifyImportService: {
        startImport: ReturnType<typeof mock>;
        listJobs: ReturnType<typeof mock>;
        getJob: ReturnType<typeof mock>;
        cancelJob: ReturnType<typeof mock>;
    };

    beforeEach(() => {
        spotifyImportService = {
            startImport: mock(async () => ({
                id: "job-1",
                status: "queued",
                sourceUrl:
                    "https://open.spotify.com/playlist/1234567890123456789012",
                spotifyPlaylistId: null,
                spotifyPlaylistName: null,
                playlistId: null,
                playlistName: null,
                sourceTotalTracks: 0,
                totalTracks: 0,
                processedTracks: 0,
                importedTracks: 0,
                duplicateTracks: 0,
                unresolvedTracks: 0,
                failedTracks: 0,
                budgetExhaustedTracks: 0,
                youtubeLookupsUsed: 0,
                maxTrackCount: 100,
                maxYouTubeLookups: 20,
                maxConcurrentImports: 1,
                truncated: false,
                cancelRequested: false,
                error: null,
                createdAt: new Date("2026-03-11T12:00:00.000Z"),
                startedAt: null,
                finishedAt: null,
                items: [],
            })),
            listJobs: mock(async () => []),
            getJob: mock(async () => ({
                id: "job-1",
                status: "running",
                sourceUrl:
                    "https://open.spotify.com/playlist/1234567890123456789012",
                spotifyPlaylistId: "spotify-1",
                spotifyPlaylistName: "Mix",
                playlistId: "playlist-1",
                playlistName: "Mix",
                sourceTotalTracks: 40,
                totalTracks: 20,
                processedTracks: 10,
                importedTracks: 8,
                duplicateTracks: 1,
                unresolvedTracks: 1,
                failedTracks: 0,
                budgetExhaustedTracks: 0,
                youtubeLookupsUsed: 10,
                maxTrackCount: 100,
                maxYouTubeLookups: 20,
                maxConcurrentImports: 1,
                truncated: false,
                cancelRequested: false,
                error: null,
                createdAt: new Date("2026-03-11T12:00:00.000Z"),
                startedAt: new Date("2026-03-11T12:00:01.000Z"),
                finishedAt: null,
                items: [],
            })),
            cancelJob: mock(async () => ({
                id: "job-1",
                status: "cancelled",
                sourceUrl:
                    "https://open.spotify.com/playlist/1234567890123456789012",
                spotifyPlaylistId: "spotify-1",
                spotifyPlaylistName: "Mix",
                playlistId: "playlist-1",
                playlistName: "Mix",
                sourceTotalTracks: 40,
                totalTracks: 20,
                processedTracks: 10,
                importedTracks: 8,
                duplicateTracks: 1,
                unresolvedTracks: 1,
                failedTracks: 0,
                budgetExhaustedTracks: 0,
                youtubeLookupsUsed: 10,
                maxTrackCount: 100,
                maxYouTubeLookups: 20,
                maxConcurrentImports: 1,
                truncated: false,
                cancelRequested: true,
                error: null,
                createdAt: new Date("2026-03-11T12:00:00.000Z"),
                startedAt: new Date("2026-03-11T12:00:01.000Z"),
                finishedAt: new Date("2026-03-11T12:05:00.000Z"),
                items: [],
            })),
        };

        controller = new PlaylistController(
            {
                list: mock(async () => []),
                create: mock(async () => ({ id: "playlist-1" })),
                update: mock(async () => {}),
                remove: mock(async () => {}),
                getTracks: mock(async () => []),
                addTrack: mock(async () => ({})),
                removeTrack: mock(async () => {}),
                reorderTracks: mock(async () => {}),
            } as any,
            spotifyImportService as any,
        );

        app = new Hono();
        app.use("*", async (c, next) => {
            (c as any).set("userId", "user-1");
            await next();
        });
        app.post("/api/playlists/imports/spotify", (c) =>
            controller.startSpotifyImport(c),
        );
        app.get("/api/playlists/imports", (c) =>
            controller.listSpotifyImports(c),
        );
        app.get("/api/playlists/imports/:jobId", (c) =>
            controller.getSpotifyImport(c),
        );
        app.post("/api/playlists/imports/:jobId/cancel", (c) =>
            controller.cancelSpotifyImport(c),
        );
    });

    it("starts spotify imports asynchronously", async () => {
        const response = await app.request("http://localhost/api/playlists/imports/spotify", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                url: "https://open.spotify.com/playlist/1234567890123456789012",
            }),
        });

        expect(response.status).toBe(202);
        expect(spotifyImportService.startImport).toHaveBeenCalledWith("user-1", {
            url: "https://open.spotify.com/playlist/1234567890123456789012",
        });
    });

    it("lists spotify import jobs for the current user", async () => {
        const response = await app.request("http://localhost/api/playlists/imports");

        expect(response.status).toBe(200);
        expect(spotifyImportService.listJobs).toHaveBeenCalledWith("user-1");
    });

    it("returns a specific import job", async () => {
        const response = await app.request("http://localhost/api/playlists/imports/job-1");
        const payload = (await response.json()) as {
            id: string;
            playlistId: string | null;
        };

        expect(response.status).toBe(200);
        expect(payload).toEqual(
            expect.objectContaining({
                id: "job-1",
                playlistId: "playlist-1",
            }),
        );
    });

    it("cancels a running import job", async () => {
        const response = await app.request(
            "http://localhost/api/playlists/imports/job-1/cancel",
            {
                method: "POST",
            },
        );
        const payload = (await response.json()) as {
            status: string;
            cancelRequested: boolean;
        };

        expect(response.status).toBe(202);
        expect(payload.status).toBe("cancelled");
        expect(payload.cancelRequested).toBeTrue();
    });
});

import { beforeEach, describe, expect, it, mock } from "bun:test";
import { ConflictError } from "../errors/ApplicationError";
import type { MediaSearchGateway } from "../ports/MediaSearchGateway";
import type {
    CachedSpotifyImportMatch,
    SpotifyImportJobRecord,
    SpotifyImportJobStore,
} from "../ports/SpotifyImportJobStore";
import type { SpotifyPlaylistGateway } from "../ports/SpotifyPlaylistGateway";
import { SpotifyPlaylistImportService } from "./SpotifyPlaylistImportService";

class InMemorySpotifyImportJobStore implements SpotifyImportJobStore {
    jobs = new Map<string, SpotifyImportJobRecord>();
    matches = new Map<string, CachedSpotifyImportMatch>();
    acquiredSlots = 0;
    allowAcquire = true;

    async tryAcquireUserImportSlot() {
        if (!this.allowAcquire) {
            return false;
        }

        this.acquiredSlots += 1;
        return true;
    }

    async releaseUserImportSlot() {
        this.acquiredSlots = Math.max(0, this.acquiredSlots - 1);
    }

    async saveJob(job: SpotifyImportJobRecord) {
        this.jobs.set(job.id, {
            ...job,
            items: [...job.items],
        });
    }

    async getJob(jobId: string) {
        const job = this.jobs.get(jobId);
        return job
            ? {
                  ...job,
                  items: [...job.items],
              }
            : null;
    }

    async listJobsByUserId(userId: string) {
        return [...this.jobs.values()].filter((job) => job.userId === userId);
    }

    async getCachedMatch(cacheKey: string) {
        return this.matches.get(cacheKey) ?? null;
    }

    async setCachedMatch(cacheKey: string, match: CachedSpotifyImportMatch) {
        this.matches.set(cacheKey, match);
    }
}

describe("SpotifyPlaylistImportService", () => {
    let playlistService: {
        create: ReturnType<typeof mock>;
        addTrack: ReturnType<typeof mock>;
    };
    let spotifyGateway: SpotifyPlaylistGateway;
    let mediaGateway: MediaSearchGateway;
    let jobStore: InMemorySpotifyImportJobStore;
    let scheduledTask: (() => void) | null;
    let service: SpotifyPlaylistImportService;

    beforeEach(() => {
        scheduledTask = null;
        playlistService = {
            create: mock(async () => ({
                id: "playlist-1",
                name: "Imported",
                isActive: false,
            })),
            addTrack: mock(async () => ({})),
        };
        spotifyGateway = {
            fetchPlaylist: mock(async () => ({
                id: "spotify-playlist-1",
                name: "Spotify Mix",
                totalTracks: 3,
                tracks: [
                    {
                        id: "track-1",
                        title: "Song One",
                        artists: ["Artist One"],
                        durationMs: 180000,
                    },
                    {
                        id: "track-2",
                        title: "Unknown Song",
                        artists: ["Nobody"],
                        durationMs: 210000,
                    },
                    {
                        id: "track-3",
                        title: "Song Duplicate",
                        artists: ["Artist Two"],
                        durationMs: 220000,
                    },
                ],
            })),
        };
        mediaGateway = {
            searchYouTube: mock(async (query: string) => {
                if (query.includes("Song One")) {
                    return [
                        {
                            sourceId: "yt-song-1",
                            source: "youtube",
                            title: "Artist One - Song One",
                            artist: "Artist One Topic",
                            thumbnailUrl: null,
                        },
                    ];
                }

                if (query.includes("Song Duplicate")) {
                    return [
                        {
                            sourceId: "yt-song-dup",
                            source: "youtube",
                            title: "Song Duplicate",
                            artist: "Artist Two",
                            thumbnailUrl: null,
                        },
                    ];
                }

                return [];
            }),
            resolveUrl: mock(async () => {
                throw new Error("not used");
            }),
            resolveYouTubeId: mock(async () => {
                throw new Error("not used");
            }),
        };
        jobStore = new InMemorySpotifyImportJobStore();

        playlistService.addTrack.mockImplementation(
            async (
                _userId: string,
                _playlistId: string,
                input: { sourceId?: string },
            ) => {
                if (input.sourceId === "yt-song-dup") {
                    throw new ConflictError("duplicate");
                }

                return {};
            },
        );

        service = new SpotifyPlaylistImportService(
            playlistService,
            spotifyGateway,
            mediaGateway,
            jobStore,
            {
                maxTrackCount: 10,
                maxYouTubeLookups: 5,
                schedule: (task) => {
                    scheduledTask = task;
                },
            },
        );
    });

    it("rejects new imports when the user concurrency limit has been reached", async () => {
        jobStore.allowAcquire = false;

        await expect(
            service.startImport("user-1", {
                url: "https://open.spotify.com/playlist/1234567890123456789012",
            }),
        ).rejects.toThrow("limite de importações simultâneas");
    });

    it("imports tracks asynchronously, skips unresolved items and disables progression XP", async () => {
        const job = await service.startImport("user-1", {
            url: "https://open.spotify.com/playlist/1234567890123456789012",
        });

        expect(scheduledTask).not.toBeNull();
        scheduledTask?.();
        await waitForJobToSettle(jobStore, job.id);

        const storedJob = await jobStore.getJob(job.id);
        expect(storedJob?.status).toBe("partial");
        expect(storedJob?.playlistId).toBe("playlist-1");
        expect(storedJob?.importedTracks).toBe(1);
        expect(storedJob?.duplicateTracks).toBe(1);
        expect(storedJob?.unresolvedTracks).toBe(1);
        expect(storedJob?.youtubeLookupsUsed).toBe(3);
        expect(playlistService.create).toHaveBeenCalledTimes(1);
        expect(playlistService.addTrack).toHaveBeenCalledWith(
            "user-1",
            "playlist-1",
            {
                source: "youtube",
                sourceId: "yt-song-1",
            },
            { awardProgression: false },
        );
        expect(jobStore.acquiredSlots).toBe(0);
    });

    it("stops unresolved processing when the YouTube lookup budget is exhausted", async () => {
        service = new SpotifyPlaylistImportService(
            playlistService,
            spotifyGateway,
            mediaGateway,
            jobStore,
            {
                maxTrackCount: 10,
                maxYouTubeLookups: 1,
                schedule: (task) => {
                    scheduledTask = task;
                },
            },
        );

        const job = await service.startImport("user-1", {
            url: "https://open.spotify.com/playlist/1234567890123456789012",
        });

        scheduledTask?.();
        await waitForJobToSettle(jobStore, job.id);

        const storedJob = await jobStore.getJob(job.id);
        expect(storedJob?.status).toBe("partial");
        expect(storedJob?.youtubeLookupsUsed).toBe(1);
        expect(storedJob?.budgetExhaustedTracks).toBe(2);
    });
});

async function waitForJobToSettle(
    jobStore: InMemorySpotifyImportJobStore,
    jobId: string,
) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
        const job = await jobStore.getJob(jobId);
        if (
            job &&
            job.status !== "queued" &&
            job.status !== "running"
        ) {
            return job;
        }

        await Promise.resolve();
    }

    throw new Error("job did not settle");
}

import { beforeEach, describe, expect, it, mock } from "bun:test";
import { ApplicationError, ConflictError } from "../errors/ApplicationError";
import type { MediaSearchGateway } from "../ports/MediaSearchGateway";
import type { PlaylistRepository } from "../ports/PlaylistRepository";
import { PlaylistService } from "./PlaylistService";

describe("PlaylistService", () => {
    let repository: PlaylistRepository;
    let mediaGateway: MediaSearchGateway;
    let progressionService: { awardXp: ReturnType<typeof mock> };
    let service: PlaylistService;

    beforeEach(() => {
        repository = {
            listByUserId: mock(async () => []),
            countByUserId: mock(async () => 0),
            createPlaylist: mock(async () => {}),
            findOwnedPlaylist: mock(async () => ({
                id: "playlist-1",
                userId: "user-1",
                name: "Main",
                isActive: true,
            })),
            deactivateAll: mock(async () => {}),
            updatePlaylist: mock(async () => {}),
            deletePlaylistTracks: mock(async () => {}),
            deletePlaylist: mock(async () => {}),
            listTracks: mock(async () => []),
            createTrack: mock(async () => {}),
            listTrackEntries: mock(async () => []),
            addTrackToPlaylist: mock(async () => {}),
            deleteTrackFromPlaylist: mock(async () => {}),
            updateTrackPositions: mock(async () => {}),
            updateTrackMetadata: mock(async () => {}),
        };

        mediaGateway = {
            searchYouTube: mock(async () => []),
            resolveUrl: mock(async () => ({
                sourceId: "track-1",
                source: "youtube",
                title: "Track",
                artist: "Artist",
                durationMs: 120000,
                thumbnailUrl: "/track.png",
            })),
            resolveYouTubeId: mock(async () => ({
                sourceId: "track-1",
                source: "youtube",
                title: "Track",
                artist: "Artist",
                durationMs: 120000,
                thumbnailUrl: "/track.png",
            })),
        };

        progressionService = {
            awardXp: mock(async () => null),
        };

        service = new PlaylistService(
            repository,
            mediaGateway,
            progressionService,
        );
    });

    it("marks the first playlist as active when created", async () => {
        const playlist = await service.create("user-1", { name: "Main" });
        expect(playlist.isActive).toBeTrue();
        expect(
            (repository.createPlaylist as ReturnType<typeof mock>).mock.calls,
        ).toHaveLength(1);
    });

    it("rejects invalid manual track payloads", async () => {
        await expect(
            service.addTrack("user-1", "playlist-1", {
                source: "youtube",
                title: "Track",
            }),
        ).rejects.toThrow(ApplicationError);
    });

    it("adds a resolved track and preserves the awarded progression hook", async () => {
        const result = await service.addTrack("user-1", "playlist-1", {
            url: "https://youtu.be/track-1",
        });

        expect(result.track.position).toBe(0);
        expect(
            (progressionService.awardXp as ReturnType<typeof mock>).mock.calls,
        ).toHaveLength(1);
    });

    it("can add imported tracks without awarding progression XP", async () => {
        await service.addTrack(
            "user-1",
            "playlist-1",
            {
                source: "youtube",
                sourceId: "track-1",
            },
            {
                awardProgression: false,
            },
        );

        expect(
            (progressionService.awardXp as ReturnType<typeof mock>).mock.calls,
        ).toHaveLength(0);
    });

    it("rejects duplicate tracks in the same playlist", async () => {
        (repository.listTracks as ReturnType<typeof mock>).mockResolvedValueOnce([
            {
                id: "existing-track",
                sourceId: "track-1",
                source: "youtube",
                title: "Track",
                artist: "Artist",
                durationMs: 120000,
                thumbnailUrl: "/track.png",
                position: 0,
            },
        ]);

        await expect(
            service.addTrack("user-1", "playlist-1", {
                url: "https://youtu.be/track-1",
            }),
        ).rejects.toThrow(ConflictError);
    });

    it("rejects track reorder requests with a different track set", async () => {
        (
            repository.listTrackEntries as ReturnType<typeof mock>
        ).mockResolvedValueOnce([
            { id: "entry-1", trackId: "track-1" },
            { id: "entry-2", trackId: "track-2" },
        ]);

        await expect(
            service.reorderTracks("user-1", "playlist-1", [
                "track-1",
                "track-3",
            ]),
        ).rejects.toThrow(ApplicationError);
    });
});

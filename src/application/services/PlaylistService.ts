import { ApplicationError, ConflictError, NotFoundError } from "../errors/ApplicationError";
import { getPlaylistTrackXpOptions } from "./ProgressionPolicy";
import type { ProgressionService } from "./ProgressionService";
import type { MediaSearchGateway } from "../ports/MediaSearchGateway";
import type { PlaylistRepository } from "../ports/PlaylistRepository";
import type { MediaSource } from "../../domain/entities/Track";

type PlaylistTrackInput = {
    url?: string;
    sourceId?: string;
    source?: string;
    title?: string;
    artist?: string;
    durationMs?: number | null;
    thumbnailUrl?: string | null;
};

export class PlaylistService {
    constructor(
        private readonly playlistRepository: PlaylistRepository,
        private readonly mediaGateway: MediaSearchGateway,
        private readonly progressionService: Pick<
            ProgressionService,
            "awardXp"
        >,
    ) {}

    list(userId: string) {
        return this.playlistRepository.listByUserId(userId);
    }

    async create(userId: string, input: { name?: string }) {
        const name = input.name?.trim() ?? "";
        if (!name) {
            throw new ApplicationError("Name is required");
        }

        const playlist = {
            id: crypto.randomUUID(),
            userId,
            name,
            isActive:
                (await this.playlistRepository.countByUserId(userId)) === 0,
        };

        await this.playlistRepository.createPlaylist(playlist);
        return {
            id: playlist.id,
            name: playlist.name,
            isActive: playlist.isActive,
        };
    }

    async update(
        userId: string,
        playlistId: string,
        input: { name?: string; isActive?: boolean },
    ) {
        await this.requireOwnedPlaylist(userId, playlistId);

        const updates: { name?: string; isActive?: boolean; updatedAt: Date } =
            {
                updatedAt: new Date(),
            };

        if (input.name !== undefined) {
            updates.name = input.name.trim();
        }

        if (input.isActive === true) {
            await this.playlistRepository.deactivateAll(userId);
            updates.isActive = true;
        }

        await this.playlistRepository.updatePlaylist(playlistId, updates);
    }

    async remove(userId: string, playlistId: string) {
        await this.requireOwnedPlaylist(userId, playlistId);
        await this.playlistRepository.deletePlaylistTracks(playlistId);
        await this.playlistRepository.deletePlaylist(playlistId);
    }

    async getTracks(userId: string, playlistId: string) {
        await this.requireOwnedPlaylist(userId, playlistId);
        const tracks = await this.playlistRepository.listTracks(playlistId);
        void this.refreshLegacyYouTubeMetadata(tracks).catch(() => {});
        return tracks;
    }

    async addTrack(
        userId: string,
        playlistId: string,
        input: PlaylistTrackInput,
        options: {
            awardProgression?: boolean;
        } = {},
    ) {
        await this.requireOwnedPlaylist(userId, playlistId);

        let track = null;

        if (input.url?.trim()) {
            track = await this.mediaGateway.resolveUrl(input.url.trim());
        }

        if (!track && input.source === "youtube" && input.sourceId?.trim()) {
            track = await this.mediaGateway.resolveYouTubeId(
                input.sourceId.trim(),
            );
        }

        if (
            !track &&
            (!input.sourceId?.trim() ||
                !input.source ||
                !input.title?.trim() ||
                !input.artist?.trim() ||
                !input.durationMs ||
                input.durationMs <= 0)
        ) {
            throw new ApplicationError("Track payload is invalid");
        }

        const nextTrack = {
            id: crypto.randomUUID(),
            sourceId: track?.sourceId ?? input.sourceId!.trim(),
            source: track?.source ?? input.source!,
            title: track?.title ?? input.title!.trim(),
            artist: track?.artist ?? input.artist!.trim(),
            durationMs: track?.durationMs ?? input.durationMs!,
            thumbnailUrl: track?.thumbnailUrl ?? input.thumbnailUrl ?? null,
        };

        const existingTracks = await this.playlistRepository.listTracks(playlistId);
        const duplicatedTrack = existingTracks.find(
            (currentTrack) =>
                currentTrack.source === nextTrack.source ||
                currentTrack.sourceId === nextTrack.sourceId,
        );
        if (duplicatedTrack) {
            throw new ConflictError("Essa música já está nesta playlist");
        }

        await this.playlistRepository.createTrack(nextTrack);

        const position = (
            await this.playlistRepository.listTrackEntries(playlistId)
        ).length + 1;
        await this.playlistRepository.addTrackToPlaylist({
            id: crypto.randomUUID(),
            playlistId,
            trackId: nextTrack.id,
            position,
        });

        const progression =
            options.awardProgression === false
                ? null
                : await this.progressionService.awardXp(
                      userId,
                      "playlist_track_added",
                      getPlaylistTrackXpOptions({
                          source: nextTrack.source as MediaSource,
                          sourceId: nextTrack.sourceId,
                      }),
                  );

        return {
            track: {
                ...nextTrack,
                position,
            },
            progression,
        };
    }

    async removeTrack(userId: string, playlistId: string, trackId: string) {
        await this.requireOwnedPlaylist(userId, playlistId);
        await this.playlistRepository.deleteTrackFromPlaylist(
            playlistId,
            trackId,
        );
        await this.normalizeTrackPositions(playlistId);
    }

    async reorderTracks(
        userId: string,
        playlistId: string,
        trackIds: string[],
    ) {
        await this.requireOwnedPlaylist(userId, playlistId);

        if (!Array.isArray(trackIds) || trackIds.length === 0) {
            throw new ApplicationError("trackIds is required");
        }

        const currentTracks =
            await this.playlistRepository.listTrackEntries(playlistId);
        if (currentTracks.length !== trackIds.length) {
            throw new ApplicationError(
                "trackIds length does not match playlist size",
            );
        }

        const currentIds = currentTracks.map((track) => track.trackId).sort();
        const nextIds = [...trackIds].sort();
        const hasSameTrackSet = currentIds.every(
            (trackId, index) => trackId === nextIds[index],
        );
        if (!hasSameTrackSet) {
            throw new ApplicationError(
                "trackIds must match the playlist tracks",
            );
        }

        const entryByTrackId = new Map(
            currentTracks.map((track) => [track.trackId, track.id]),
        );
        await this.playlistRepository.updateTrackPositions(
            trackIds.flatMap((trackId, position) => {
                const id = entryByTrackId.get(trackId);
                return id ? [{ id, position }] : [];
            }),
        );
    }

    private async requireOwnedPlaylist(userId: string, playlistId: string) {
        const playlist = await this.playlistRepository.findOwnedPlaylist(
            userId,
            playlistId,
        );
        if (!playlist) {
            throw new NotFoundError("Playlist not found");
        }

        return playlist;
    }

    private async normalizeTrackPositions(playlistId: string) {
        const entries =
            await this.playlistRepository.listTrackEntries(playlistId);
        await this.playlistRepository.updateTrackPositions(
            entries.map((entry, position) => ({ id: entry.id, position })),
        );
    }

    private async refreshLegacyYouTubeMetadata(
        tracks: Awaited<ReturnType<PlaylistRepository["listTracks"]>>,
    ) {
        for (const track of tracks) {
            if (!this.isLegacyMockTrack(track)) {
                continue;
            }

            const refreshed = await this.mediaGateway.resolveYouTubeId(
                track.sourceId,
            );
            await this.playlistRepository.updateTrackMetadata(track.id, {
                title: refreshed.title,
                artist: refreshed.artist,
                durationMs: refreshed.durationMs,
                thumbnailUrl: refreshed.thumbnailUrl,
            });
        }
    }

    private isLegacyMockTrack(track: {
        source: string;
        title: string;
        artist: string;
    }) {
        return (
            track.source === "youtube" &&
            (track.title.includes("Mocked API") ||
                track.artist.includes("Mocked"))
        );
    }
}

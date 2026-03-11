import { createHash } from "node:crypto";
import {
    ApplicationError,
    ConflictError,
    NotFoundError,
} from "../errors/ApplicationError";
import type { MediaSearchGateway } from "../ports/MediaSearchGateway";
import type {
    CachedSpotifyImportMatch,
    SpotifyImportItemRecord,
    SpotifyImportJobRecord,
    SpotifyImportJobStore,
} from "../ports/SpotifyImportJobStore";
import type {
    SpotifyPlaylistGateway,
    SpotifyPlaylistTrack,
} from "../ports/SpotifyPlaylistGateway";
import type { AppLogger } from "../../infra/observability/logger";
import { logger as appLogger } from "../../infra/observability/logger";

type PlaylistServicePort = {
    create: (
        userId: string,
        input: { name?: string },
    ) => Promise<{ id: string; name: string; isActive: boolean }>;
    addTrack: (
        userId: string,
        playlistId: string,
        input: {
            sourceId?: string;
            source?: string;
            title?: string;
            artist?: string;
            durationMs?: number | null;
            thumbnailUrl?: string | null;
            url?: string;
        },
        options?: { awardProgression?: boolean },
    ) => Promise<unknown>;
};

type SpotifyImportServiceOptions = {
    maxTrackCount?: number;
    maxYouTubeLookups?: number;
    maxConcurrentImports?: number;
    listLimit?: number;
    schedule?: (task: () => void) => void;
    logger?: AppLogger;
};

type YouTubeCandidate = CachedSpotifyImportMatch & {
    score: number;
};

type CandidateLookupResult = {
    match: CachedSpotifyImportMatch | null;
    lookupConsumed: boolean;
};

type ProcessedTrackResult = {
    item: SpotifyImportItemRecord;
    lookupConsumed: boolean;
};

const DEFAULT_MAX_TRACK_COUNT = 100;
const DEFAULT_MAX_YOUTUBE_LOOKUPS = 20;
const DEFAULT_MAX_CONCURRENT_IMPORTS = 1;
const DEFAULT_LIST_LIMIT = 10;

const LOW_SIGNAL_TOKENS = new Set([
    "official",
    "video",
    "audio",
    "lyrics",
    "lyric",
    "hd",
    "4k",
    "hq",
    "visualizer",
    "topic",
]);

const REJECT_HINTS = [
    "live",
    "karaoke",
    "instrumental",
    "sped up",
    "slowed",
    "nightcore",
    "8d",
    "remix",
    "cover",
];

function clampMinimum(value: number, minimum: number) {
    return Number.isFinite(value) ? Math.max(minimum, value) : minimum;
}

function normalizeTrackQuerySegment(value: string) {
    return value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\([^)]*\)/g, " ")
        .replace(/\[[^\]]*\]/g, " ")
        .replace(/feat\.?|ft\.?/g, " ")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function tokenize(value: string) {
    return normalizeTrackQuerySegment(value)
        .split(" ")
        .filter((token) => token.length > 1 && !LOW_SIGNAL_TOKENS.has(token));
}

function buildMatchCacheKey(track: SpotifyPlaylistTrack) {
    return createHash("sha256")
        .update(
            `${normalizeTrackQuerySegment(track.title)}|${track.artists
                .map((artist) => normalizeTrackQuerySegment(artist))
                .join(",")}`,
        )
        .digest("hex");
}

function jaccardScore(left: string[], right: string[]) {
    if (left.length === 0 || right.length === 0) {
        return 0;
    }

    const leftSet = new Set(left);
    const rightSet = new Set(right);
    let intersection = 0;
    for (const token of leftSet) {
        if (rightSet.has(token)) {
            intersection += 1;
        }
    }

    const union = new Set([...leftSet, ...rightSet]).size;
    return union === 0 ? 0 : intersection / union;
}

function includesRejectHint(value: string) {
    const normalized = normalizeTrackQuerySegment(value);
    return REJECT_HINTS.some((hint) => normalized.includes(hint));
}

function scoreCandidate(
    track: SpotifyPlaylistTrack,
    candidate: CachedSpotifyImportMatch,
): number {
    const trackTitleTokens = tokenize(track.title);
    const trackArtistTokens = tokenize(track.artists.join(" "));
    const candidateTitleTokens = tokenize(candidate.title);
    const candidateArtistTokens = tokenize(
        `${candidate.artist} ${candidate.title}`,
    );

    const titleScore = jaccardScore(trackTitleTokens, candidateTitleTokens);
    const artistScore = jaccardScore(trackArtistTokens, candidateArtistTokens);
    const penalty = includesRejectHint(`${candidate.title} ${candidate.artist}`)
        ? 0.2
        : 0;

    return titleScore * 0.72 + artistScore * 0.28 - penalty;
}

function isAcceptedCandidate(score: number) {
    return score >= 0.56;
}

function sanitizePlaylistName(name: string) {
    const trimmed = name.trim();
    if (!trimmed) {
        return "Spotify importada";
    }

    return trimmed.slice(0, 150);
}

function determineFinalStatus(job: SpotifyImportJobRecord) {
    if (job.status === "cancelled" || job.status === "failed") {
        return job.status;
    }

    if (
        job.unresolvedTracks > 0 ||
        job.failedTracks > 0 ||
        job.budgetExhaustedTracks > 0 ||
        job.truncated
    ) {
        return "partial" as const;
    }

    return "completed" as const;
}

function buildJobLogFields(job: SpotifyImportJobRecord) {
    return {
        jobId: job.id,
        userId: job.userId,
        status: job.status,
        spotifyPlaylistId: job.spotifyPlaylistId,
        spotifyPlaylistName: job.spotifyPlaylistName,
        playlistId: job.playlistId,
        playlistName: job.playlistName,
        sourceTotalTracks: job.sourceTotalTracks,
        totalTracks: job.totalTracks,
        processedTracks: job.processedTracks,
        importedTracks: job.importedTracks,
        duplicateTracks: job.duplicateTracks,
        unresolvedTracks: job.unresolvedTracks,
        failedTracks: job.failedTracks,
        budgetExhaustedTracks: job.budgetExhaustedTracks,
        youtubeLookupsUsed: job.youtubeLookupsUsed,
        truncated: job.truncated,
        cancelRequested: job.cancelRequested,
    };
}

export class SpotifyPlaylistImportService {
    private readonly maxTrackCount: number;
    private readonly maxYouTubeLookups: number;
    private readonly maxConcurrentImports: number;
    private readonly listLimit: number;
    private readonly schedule: (task: () => void) => void;
    private readonly logger: AppLogger;

    constructor(
        private readonly playlistService: PlaylistServicePort,
        private readonly spotifyGateway: SpotifyPlaylistGateway,
        private readonly mediaGateway: MediaSearchGateway,
        private readonly jobStore: SpotifyImportJobStore,
        options: SpotifyImportServiceOptions = {},
    ) {
        this.maxTrackCount = clampMinimum(
            Number(
                options.maxTrackCount ||
                    process.env.SPOTIFY_IMPORT_MAX_TRACKS ||
                    DEFAULT_MAX_TRACK_COUNT,
            ),
            1,
        );
        this.maxYouTubeLookups = clampMinimum(
            Number(
                options.maxYouTubeLookups ||
                    process.env.SPOTIFY_IMPORT_MAX_YOUTUBE_LOOKUPS ||
                    DEFAULT_MAX_YOUTUBE_LOOKUPS,
            ),
            1,
        );
        this.maxConcurrentImports = clampMinimum(
            Number(
                options.maxConcurrentImports ||
                    process.env.SPOTIFY_IMPORT_MAX_CONCURRENT_PER_USER ||
                    DEFAULT_MAX_CONCURRENT_IMPORTS,
            ),
            1,
        );
        this.listLimit = clampMinimum(
            Number(options.listLimit || DEFAULT_LIST_LIMIT),
            1,
        );
        this.schedule = options.schedule || ((task) => queueMicrotask(task));
        this.logger = (options.logger || appLogger).child({
            component: "spotify_import",
        });
    }

    async startImport(userId: string, input: { url?: string; requestId?: string }) {
        const url = input.url?.trim() || "";
        if (!url) {
            this.logger.warn("spotify.import.rejected", {
                requestId: input.requestId || null,
                userId,
                reason: "missing_url",
            });
            throw new ApplicationError(
                "URL da playlist do Spotify é obrigatória",
            );
        }

        const acquired = await this.jobStore.tryAcquireUserImportSlot(
            userId,
            this.maxConcurrentImports,
        );
        if (!acquired) {
            this.logger.warn("spotify.import.rejected", {
                requestId: input.requestId || null,
                userId,
                reason: "concurrency_limit",
                maxConcurrentImports: this.maxConcurrentImports,
            });
            throw new ConflictError(
                "Você já atingiu o limite de importações simultâneas",
            );
        }

        const job: SpotifyImportJobRecord = {
            id: crypto.randomUUID(),
            userId,
            status: "queued",
            sourceUrl: url,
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
            maxTrackCount: this.maxTrackCount,
            maxYouTubeLookups: this.maxYouTubeLookups,
            maxConcurrentImports: this.maxConcurrentImports,
            truncated: false,
            cancelRequested: false,
            error: null,
            createdAt: new Date(),
            startedAt: null,
            finishedAt: null,
            items: [],
        };

        await this.jobStore.saveJob(job);

        this.logger.info("spotify.import.queued", {
            requestId: input.requestId || null,
            userId,
            jobId: job.id,
            sourceUrl: url,
            maxTrackCount: this.maxTrackCount,
            maxYouTubeLookups: this.maxYouTubeLookups,
            maxConcurrentImports: this.maxConcurrentImports,
        });

        this.schedule(() => {
            void this.runJob(job.id);
        });

        return job;
    }

    async listJobs(userId: string) {
        return this.jobStore.listJobsByUserId(userId, this.listLimit);
    }

    async getJob(userId: string, jobId: string) {
        const job = await this.jobStore.getJob(jobId);
        if (!job || job.userId !== userId) {
            throw new NotFoundError("Importação não encontrada");
        }

        return job;
    }

    async cancelJob(
        userId: string,
        jobId: string,
        input: { requestId?: string } = {},
    ) {
        const job = await this.getJob(userId, jobId);
        if (job.status === "completed" || job.status === "partial") {
            return job;
        }

        if (job.status === "failed" || job.status === "cancelled") {
            return job;
        }

        const now = new Date();
        const cancelledJob: SpotifyImportJobRecord =
            job.status === "queued"
                ? {
                      ...job,
                      status: "cancelled",
                      cancelRequested: true,
                      finishedAt: now,
                  }
                : {
                      ...job,
                      cancelRequested: true,
                  };

        await this.jobStore.saveJob(cancelledJob);

        if (cancelledJob.status === "cancelled") {
            await this.jobStore.releaseUserImportSlot(userId);
        }

        this.logger.info("spotify.import.cancel_requested", {
            requestId: input.requestId || null,
            ...buildJobLogFields(cancelledJob),
        });

        return cancelledJob;
    }

    async runJob(jobId: string) {
        const initialJob = await this.jobStore.getJob(jobId);
        if (!initialJob) {
            return;
        }

        let currentJob: SpotifyImportJobRecord = {
            ...initialJob,
            status: initialJob.cancelRequested ? "cancelled" : "running",
            startedAt: initialJob.startedAt ?? new Date(),
        };

        if (currentJob.status === "cancelled") {
            currentJob = {
                ...currentJob,
                finishedAt: currentJob.finishedAt ?? new Date(),
            };
            await this.jobStore.saveJob(currentJob);
            await this.jobStore.releaseUserImportSlot(currentJob.userId);
            this.logger.info("spotify.import.cancelled", buildJobLogFields(currentJob));
            return;
        }

        await this.jobStore.saveJob(currentJob);
        this.logger.info("spotify.import.started", buildJobLogFields(currentJob));

        try {
            const spotifyPlaylist = await this.spotifyGateway.fetchPlaylist({
                url: currentJob.sourceUrl,
                maxTracks: this.maxTrackCount,
                jobId: currentJob.id,
            });

            currentJob = {
                ...currentJob,
                spotifyPlaylistId: spotifyPlaylist.id,
                spotifyPlaylistName: spotifyPlaylist.name,
                sourceTotalTracks: spotifyPlaylist.totalTracks,
                totalTracks: spotifyPlaylist.tracks.length,
                truncated: spotifyPlaylist.totalTracks > spotifyPlaylist.tracks.length,
            };
            await this.jobStore.saveJob(currentJob);
            this.logger.info("spotify.import.spotify_playlist_loaded", {
                ...buildJobLogFields(currentJob),
                loadedTracks: spotifyPlaylist.tracks.length,
            });

            const createdPlaylist = await this.playlistService.create(
                currentJob.userId,
                {
                    name: sanitizePlaylistName(spotifyPlaylist.name),
                },
            );

            currentJob = {
                ...currentJob,
                playlistId: createdPlaylist.id,
                playlistName: createdPlaylist.name,
            };
            await this.jobStore.saveJob(currentJob);
            this.logger.info("spotify.import.destination_playlist_created", buildJobLogFields(currentJob));

            for (let index = 0; index < spotifyPlaylist.tracks.length; index += 1) {
                const reloaded = await this.jobStore.getJob(jobId);
                if (!reloaded) {
                    break;
                }

                currentJob = reloaded;
                if (currentJob.cancelRequested) {
                    currentJob = {
                        ...currentJob,
                        status: "cancelled",
                        finishedAt: new Date(),
                    };
                    await this.jobStore.saveJob(currentJob);
                    this.logger.info("spotify.import.cancelled", buildJobLogFields(currentJob));
                    return;
                }

                const track = spotifyPlaylist.tracks[index];
                if (!track) {
                    continue;
                }
                const result = await this.processTrack(currentJob, track, index);
                currentJob = this.applyItemResult(currentJob, result);
                await this.jobStore.saveJob(currentJob);
            }

            const completedJob = {
                ...currentJob,
                status: determineFinalStatus(currentJob),
                finishedAt: new Date(),
            };
            await this.jobStore.saveJob(completedJob);
            if (completedJob.status === "completed") {
                this.logger.info("spotify.import.finished", buildJobLogFields(completedJob));
            } else {
                this.logger.warn("spotify.import.finished", buildJobLogFields(completedJob));
            }
        } catch (error: any) {
            const failedJob = {
                ...(await this.jobStore.getJob(jobId)) ?? currentJob,
                status: "failed" as const,
                error:
                    error instanceof Error
                        ? error.message
                        : "Falha ao importar playlist do Spotify",
                finishedAt: new Date(),
            };
            await this.jobStore.saveJob(failedJob);
            this.logger.error("spotify.import.failed", {
                ...buildJobLogFields(failedJob),
                error,
            });
        } finally {
            await this.jobStore.releaseUserImportSlot(currentJob.userId);
        }
    }

    private async processTrack(
        job: SpotifyImportJobRecord,
        track: SpotifyPlaylistTrack,
        index: number,
    ): Promise<ProcessedTrackResult> {
        const cacheKey = buildMatchCacheKey(track);
        const cachedMatch = await this.jobStore.getCachedMatch(cacheKey);
        const lookupResult = cachedMatch
            ? { match: cachedMatch, lookupConsumed: false }
            : await this.lookupCandidate(job, track, cacheKey).catch(
                  (error): CandidateLookupResult => {
                      this.logger.warn("spotify.import.lookup_failed", {
                          jobId: job.id,
                          userId: job.userId,
                          trackIndex: index,
                          spotifyTrackId: track.id,
                          title: track.title,
                          artist: track.artists[0] || null,
                          error,
                      });
                      return {
                          match: null,
                          lookupConsumed: true,
                      };
                  },
              );
        const matchedCandidate = lookupResult.match;
        const effectiveJob = lookupResult.lookupConsumed
            ? {
                  ...job,
                  youtubeLookupsUsed: Math.min(
                      job.maxYouTubeLookups,
                      job.youtubeLookupsUsed + 1,
                  ),
              }
            : job;

        if (!matchedCandidate) {
            if (
                !lookupResult.lookupConsumed &&
                job.youtubeLookupsUsed >= job.maxYouTubeLookups
            ) {
                return {
                    lookupConsumed: lookupResult.lookupConsumed,
                    item: {
                        index,
                        spotifyTrackId: track.id,
                        title: track.title,
                        artists: track.artists,
                        durationMs: track.durationMs,
                        status: "budget_exhausted",
                        message:
                            "Orçamento de buscas do YouTube esgotado para esta importação",
                        matchedSourceId: null,
                        matchedTitle: null,
                        matchedArtist: null,
                    },
                };
            }

            return {
                lookupConsumed: lookupResult.lookupConsumed,
                item: {
                    index,
                    spotifyTrackId: track.id,
                    title: track.title,
                    artists: track.artists,
                    durationMs: track.durationMs,
                    status: "unresolved",
                    message:
                        "Nenhuma música relacionada confiável foi encontrada no YouTube",
                    matchedSourceId: null,
                    matchedTitle: null,
                    matchedArtist: null,
                },
            };
        }

        try {
            await this.playlistService.addTrack(
                effectiveJob.userId,
                effectiveJob.playlistId || "",
                {
                    source: "youtube",
                    sourceId: matchedCandidate.sourceId,
                },
                { awardProgression: false },
            );

            return {
                lookupConsumed: lookupResult.lookupConsumed,
                item: {
                    index,
                    spotifyTrackId: track.id,
                    title: track.title,
                    artists: track.artists,
                    durationMs: track.durationMs,
                    status: "imported",
                    message: null,
                    matchedSourceId: matchedCandidate.sourceId,
                    matchedTitle: matchedCandidate.title,
                    matchedArtist: matchedCandidate.artist,
                },
            };
        } catch (error) {
            if (error instanceof ConflictError) {
                return {
                    lookupConsumed: lookupResult.lookupConsumed,
                    item: {
                        index,
                        spotifyTrackId: track.id,
                        title: track.title,
                        artists: track.artists,
                        durationMs: track.durationMs,
                        status: "duplicate",
                        message:
                            "A faixa correspondente já estava na playlist importada",
                        matchedSourceId: matchedCandidate.sourceId,
                        matchedTitle: matchedCandidate.title,
                        matchedArtist: matchedCandidate.artist,
                    },
                };
            }

            this.logger.error("spotify.import.track_failed", {
                jobId: effectiveJob.id,
                userId: effectiveJob.userId,
                playlistId: effectiveJob.playlistId,
                trackIndex: index,
                spotifyTrackId: track.id,
                title: track.title,
                artist: track.artists[0] || null,
                matchedSourceId: matchedCandidate.sourceId,
                error,
            });

            return {
                lookupConsumed: lookupResult.lookupConsumed,
                item: {
                    index,
                    spotifyTrackId: track.id,
                    title: track.title,
                    artists: track.artists,
                    durationMs: track.durationMs,
                    status: "failed",
                    message:
                        error instanceof Error
                            ? error.message
                            : "Não foi possível adicionar a faixa correspondente",
                    matchedSourceId: matchedCandidate.sourceId,
                    matchedTitle: matchedCandidate.title,
                    matchedArtist: matchedCandidate.artist,
                },
            };
        }
    }

    private async lookupCandidate(
        job: SpotifyImportJobRecord,
        track: SpotifyPlaylistTrack,
        cacheKey: string,
    ): Promise<CandidateLookupResult> {
        if (job.youtubeLookupsUsed >= job.maxYouTubeLookups) {
            return {
                match: null,
                lookupConsumed: false,
            };
        }

        const results = await this.mediaGateway.searchYouTube(
            `${track.artists[0] || ""} ${track.title}`.trim(),
            5,
        );

        const candidate = results
            .map((result) => ({
                sourceId: result.sourceId,
                title: result.title,
                artist: result.artist,
                thumbnailUrl: result.thumbnailUrl,
                score: scoreCandidate(track, result),
            }))
            .sort((left, right) => right.score - left.score)[0] as
            | YouTubeCandidate
            | undefined;

        if (!candidate || !isAcceptedCandidate(candidate.score)) {
            return {
                match: null,
                lookupConsumed: true,
            };
        }

        const match: CachedSpotifyImportMatch = {
            sourceId: candidate.sourceId,
            title: candidate.title,
            artist: candidate.artist,
            thumbnailUrl: candidate.thumbnailUrl,
        };
        await this.jobStore.setCachedMatch(cacheKey, match);
        return {
            match,
            lookupConsumed: true,
        };
    }

    private applyItemResult(
        job: SpotifyImportJobRecord,
        result: ProcessedTrackResult,
    ): SpotifyImportJobRecord {
        const { item, lookupConsumed } = result;
        return {
            ...job,
            processedTracks: job.processedTracks + 1,
            youtubeLookupsUsed:
                job.youtubeLookupsUsed + (lookupConsumed ? 1 : 0),
            importedTracks:
                job.importedTracks + (item.status === "imported" ? 1 : 0),
            duplicateTracks:
                job.duplicateTracks + (item.status === "duplicate" ? 1 : 0),
            unresolvedTracks:
                job.unresolvedTracks + (item.status === "unresolved" ? 1 : 0),
            failedTracks: job.failedTracks + (item.status === "failed" ? 1 : 0),
            budgetExhaustedTracks:
                job.budgetExhaustedTracks +
                (item.status === "budget_exhausted" ? 1 : 0),
            items: [...job.items, item],
        };
    }
}

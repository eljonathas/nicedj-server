import type {
    CachedSpotifyImportMatch,
    SpotifyImportJobRecord,
    SpotifyImportJobStore,
    SpotifyImportItemRecord,
} from "../../application/ports/SpotifyImportJobStore";
import { getRedisClient } from "../redis/redisClient";

const JOB_KEY_PREFIX = "nicedj:spotify-import:job:";
const USER_JOBS_KEY_PREFIX = "nicedj:spotify-import:user-jobs:";
const USER_CONCURRENCY_KEY_PREFIX = "nicedj:spotify-import:user-active:";
const MATCH_CACHE_KEY_PREFIX = "nicedj:spotify-import:match:";
const DEFAULT_JOB_TTL_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_MATCH_TTL_SECONDS = 7 * 24 * 60 * 60;
const DEFAULT_CONCURRENCY_TTL_SECONDS = 4 * 60 * 60;
const MAX_USER_JOB_HISTORY = 20;

type StoredSpotifyImportItemRecord = Omit<SpotifyImportItemRecord, never>;

type StoredSpotifyImportJobRecord = Omit<
    SpotifyImportJobRecord,
    "createdAt" | "startedAt" | "finishedAt" | "items"
> & {
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
    items: StoredSpotifyImportItemRecord[];
};

function getJobKey(jobId: string) {
    return `${JOB_KEY_PREFIX}${jobId}`;
}

function getUserJobsKey(userId: string) {
    return `${USER_JOBS_KEY_PREFIX}${userId}`;
}

function getUserConcurrencyKey(userId: string) {
    return `${USER_CONCURRENCY_KEY_PREFIX}${userId}`;
}

function getMatchCacheKey(cacheKey: string) {
    return `${MATCH_CACHE_KEY_PREFIX}${cacheKey}`;
}

function parseInteger(value: string | number | null | undefined) {
    const numeric =
        typeof value === "number" ? value : Number(String(value || "0"));
    return Number.isFinite(numeric) ? numeric : 0;
}

function parseDate(value: string | null | undefined) {
    if (!value) {
        return null;
    }

    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function serializeJob(job: SpotifyImportJobRecord): StoredSpotifyImportJobRecord {
    return {
        ...job,
        createdAt: job.createdAt.toISOString(),
        startedAt: job.startedAt?.toISOString() ?? null,
        finishedAt: job.finishedAt?.toISOString() ?? null,
    };
}

function deserializeJob(raw: string) {
    try {
        const parsed = JSON.parse(raw) as Partial<StoredSpotifyImportJobRecord>;
        if (
            typeof parsed.id !== "string" ||
            typeof parsed.userId !== "string" ||
            typeof parsed.status !== "string" ||
            typeof parsed.sourceUrl !== "string" ||
            typeof parsed.createdAt !== "string" ||
            !Array.isArray(parsed.items)
        ) {
            return null;
        }

        const createdAt = parseDate(parsed.createdAt);
        const startedAt = parseDate(parsed.startedAt ?? null);
        const finishedAt = parseDate(parsed.finishedAt ?? null);
        if (!createdAt) {
            return null;
        }

        return {
            id: parsed.id,
            userId: parsed.userId,
            status: parsed.status as SpotifyImportJobRecord["status"],
            sourceUrl: parsed.sourceUrl,
            spotifyPlaylistId:
                typeof parsed.spotifyPlaylistId === "string"
                    ? parsed.spotifyPlaylistId
                    : null,
            spotifyPlaylistName:
                typeof parsed.spotifyPlaylistName === "string"
                    ? parsed.spotifyPlaylistName
                    : null,
            playlistId:
                typeof parsed.playlistId === "string" ? parsed.playlistId : null,
            playlistName:
                typeof parsed.playlistName === "string"
                    ? parsed.playlistName
                    : null,
            sourceTotalTracks: parseInteger(parsed.sourceTotalTracks),
            totalTracks: parseInteger(parsed.totalTracks),
            processedTracks: parseInteger(parsed.processedTracks),
            importedTracks: parseInteger(parsed.importedTracks),
            duplicateTracks: parseInteger(parsed.duplicateTracks),
            unresolvedTracks: parseInteger(parsed.unresolvedTracks),
            failedTracks: parseInteger(parsed.failedTracks),
            budgetExhaustedTracks: parseInteger(parsed.budgetExhaustedTracks),
            youtubeLookupsUsed: parseInteger(parsed.youtubeLookupsUsed),
            maxTrackCount: parseInteger(parsed.maxTrackCount),
            maxYouTubeLookups: parseInteger(parsed.maxYouTubeLookups),
            maxConcurrentImports: parseInteger(parsed.maxConcurrentImports),
            truncated: Boolean(parsed.truncated),
            cancelRequested: Boolean(parsed.cancelRequested),
            error: typeof parsed.error === "string" ? parsed.error : null,
            createdAt,
            startedAt,
            finishedAt,
            items: parsed.items.flatMap((item) => {
                if (
                    !item ||
                    typeof item !== "object" ||
                    typeof item.index !== "number" ||
                    typeof item.title !== "string" ||
                    !Array.isArray(item.artists) ||
                    typeof item.durationMs !== "number" ||
                    typeof item.status !== "string"
                ) {
                    return [];
                }

                return [
                    {
                        index: item.index,
                        spotifyTrackId:
                            typeof item.spotifyTrackId === "string"
                                ? item.spotifyTrackId
                                : null,
                        title: item.title,
                        artists: item.artists.filter(
                            (artist): artist is string =>
                                typeof artist === "string" && artist.trim().length > 0,
                        ),
                        durationMs: item.durationMs,
                        status: item.status as SpotifyImportItemRecord["status"],
                        message:
                            typeof item.message === "string" ? item.message : null,
                        matchedSourceId:
                            typeof item.matchedSourceId === "string"
                                ? item.matchedSourceId
                                : null,
                        matchedTitle:
                            typeof item.matchedTitle === "string"
                                ? item.matchedTitle
                                : null,
                        matchedArtist:
                            typeof item.matchedArtist === "string"
                                ? item.matchedArtist
                                : null,
                    } satisfies SpotifyImportItemRecord,
                ];
            }),
        } satisfies SpotifyImportJobRecord;
    } catch {
        return null;
    }
}

export class RedisSpotifyImportJobStore implements SpotifyImportJobStore {
    private readonly redis = getRedisClient();
    private readonly jobTtlSeconds = parseInteger(
        process.env.SPOTIFY_IMPORT_JOB_TTL_SECONDS || DEFAULT_JOB_TTL_SECONDS,
    );
    private readonly matchTtlSeconds = parseInteger(
        process.env.SPOTIFY_IMPORT_MATCH_CACHE_TTL_SECONDS ||
            DEFAULT_MATCH_TTL_SECONDS,
    );
    private readonly concurrencyTtlSeconds = parseInteger(
        process.env.SPOTIFY_IMPORT_CONCURRENCY_TTL_SECONDS ||
            DEFAULT_CONCURRENCY_TTL_SECONDS,
    );

    async tryAcquireUserImportSlot(
        userId: string,
        concurrencyLimit: number,
    ): Promise<boolean> {
        const result = await this.redis.send("EVAL", [
            `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local current = tonumber(redis.call("GET", key) or "0")
if current >= limit then
  return 0
end
current = redis.call("INCR", key)
if ttl > 0 then
  redis.call("EXPIRE", key, ttl)
end
return current
            `.trim(),
            "1",
            getUserConcurrencyKey(userId),
            String(Math.max(1, concurrencyLimit)),
            String(Math.max(1, this.concurrencyTtlSeconds)),
        ]);

        return parseInteger(result) > 0;
    }

    async releaseUserImportSlot(userId: string): Promise<void> {
        await this.redis.send("EVAL", [
            `
local key = KEYS[1]
local current = tonumber(redis.call("GET", key) or "0")
if current <= 1 then
  redis.call("DEL", key)
  return 0
end
current = redis.call("DECR", key)
return current
            `.trim(),
            "1",
            getUserConcurrencyKey(userId),
        ]);
    }

    async saveJob(job: SpotifyImportJobRecord): Promise<void> {
        const serialized = JSON.stringify(serializeJob(job));
        await this.redis.send("SET", [
            getJobKey(job.id),
            serialized,
            "EX",
            String(Math.max(60, this.jobTtlSeconds)),
        ]);

        const userJobsKey = getUserJobsKey(job.userId);
        await this.redis.send("LREM", [userJobsKey, "0", job.id]);
        await this.redis.send("LPUSH", [userJobsKey, job.id]);
        await this.redis.send("LTRIM", [
            userJobsKey,
            "0",
            String(MAX_USER_JOB_HISTORY - 1),
        ]);
        await this.redis.send("EXPIRE", [
            userJobsKey,
            String(Math.max(60, this.jobTtlSeconds)),
        ]);
    }

    async getJob(jobId: string): Promise<SpotifyImportJobRecord | null> {
        const raw = await this.redis.send("GET", [getJobKey(jobId)]);
        if (typeof raw !== "string" || !raw) {
            return null;
        }

        const job = deserializeJob(raw);
        if (job) {
            return job;
        }

        await this.redis.send("DEL", [getJobKey(jobId)]);
        return null;
    }

    async listJobsByUserId(
        userId: string,
        limit: number,
    ): Promise<SpotifyImportJobRecord[]> {
        const jobIds = await this.redis.send("LRANGE", [
            getUserJobsKey(userId),
            "0",
            String(Math.max(0, limit - 1)),
        ]);
        const normalizedJobIds = Array.isArray(jobIds)
            ? jobIds.filter((value): value is string => typeof value === "string")
            : [];

        const jobs = await Promise.all(
            normalizedJobIds.map((jobId) => this.getJob(jobId)),
        );

        return jobs.filter(
            (job): job is SpotifyImportJobRecord =>
                Boolean(job && job.userId === userId),
        );
    }

    async getCachedMatch(
        cacheKey: string,
    ): Promise<CachedSpotifyImportMatch | null> {
        const raw = await this.redis.send("GET", [getMatchCacheKey(cacheKey)]);
        if (typeof raw !== "string" || !raw) {
            return null;
        }

        try {
            const parsed = JSON.parse(raw) as Partial<CachedSpotifyImportMatch>;
            if (
                typeof parsed.sourceId !== "string" ||
                typeof parsed.title !== "string" ||
                typeof parsed.artist !== "string"
            ) {
                return null;
            }

            return {
                sourceId: parsed.sourceId,
                title: parsed.title,
                artist: parsed.artist,
                thumbnailUrl:
                    typeof parsed.thumbnailUrl === "string"
                        ? parsed.thumbnailUrl
                        : null,
            };
        } catch {
            return null;
        }
    }

    async setCachedMatch(
        cacheKey: string,
        match: CachedSpotifyImportMatch,
    ): Promise<void> {
        await this.redis.send("SET", [
            getMatchCacheKey(cacheKey),
            JSON.stringify(match),
            "EX",
            String(Math.max(60, this.matchTtlSeconds)),
        ]);
    }
}

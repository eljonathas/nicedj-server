import type { MediaSource } from "../../domain/entities/Track";
import type { VoteType } from "../../domain/entities/Vote";

const PLAYLIST_TRACK_ADDED_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const DJ_TRACK_REPLAY_COOLDOWN_MS = 30 * 60 * 1000;
const DJ_MIN_TRACK_DURATION_MS = 60 * 1000;
const DJ_MIN_PLAYED_MS = 60 * 1000;
const DJ_REQUIRED_COMPLETION_RATIO = 0.8;
const DJ_MAX_REQUIRED_PLAY_MS = 3 * 60 * 1000;

interface MediaIdentity {
    source: MediaSource;
    sourceId: string;
}

interface PlaybackIdentity extends MediaIdentity {
    durationMs: number;
}

function getMediaKey(prefix: string, media: MediaIdentity) {
    return `${prefix}:${media.source}:${media.sourceId}`;
}

export function getPlaylistTrackXpOptions(media: MediaIdentity) {
    return {
        uniqueKey: getMediaKey("playlist:add", media),
        cooldownMs: PLAYLIST_TRACK_ADDED_COOLDOWN_MS,
    };
}

export function getVoteXpOptions(
    media: PlaybackIdentity,
    voteType: Extract<VoteType, "woot" | "grab">,
) {
    return {
        uniqueKey: getMediaKey(`vote:${voteType}`, media),
        cooldownMs: Math.max(media.durationMs, DJ_MIN_PLAYED_MS),
    };
}

export function getDjPlaybackXpOptions(media: MediaIdentity) {
    return {
        uniqueKey: getMediaKey("dj:play", media),
        cooldownMs: DJ_TRACK_REPLAY_COOLDOWN_MS,
    };
}

export function isDjPlaybackEligibleForXp(
    playback: PlaybackIdentity,
    playedMs: number,
) {
    if (playback.durationMs < DJ_MIN_TRACK_DURATION_MS) {
        return false;
    }

    const requiredPlayedMs = Math.max(
        DJ_MIN_PLAYED_MS,
        Math.min(
            Math.floor(playback.durationMs * DJ_REQUIRED_COMPLETION_RATIO),
            DJ_MAX_REQUIRED_PLAY_MS,
        ),
    );

    return playedMs >= requiredPlayedMs;
}

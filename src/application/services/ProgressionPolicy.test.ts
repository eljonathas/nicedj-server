import { describe, expect, it } from "bun:test";
import {
    getDjPlaybackXpOptions,
    getPlaylistTrackXpOptions,
    getVoteXpOptions,
    isDjPlaybackEligibleForXp,
} from "./ProgressionPolicy";

describe("ProgressionPolicy", () => {
    it("should throttle repeated playlist additions for the same media", () => {
        const options = getPlaylistTrackXpOptions({
            source: "youtube",
            sourceId: "abc123",
        });

        expect(options.uniqueKey).toBe("playlist:add:youtube:abc123");
        expect(options.cooldownMs).toBe(21600000);
    });

    it("should scope vote xp to the media and vote type", () => {
        const options = getVoteXpOptions(
            {
                source: "youtube",
                sourceId: "abc123",
                durationMs: 90000,
            },
            "woot",
        );

        expect(options.uniqueKey).toBe("vote:woot:youtube:abc123");
        expect(options.cooldownMs).toBe(90000);
    });

    it("should block dj xp for tracks that are too short", () => {
        const eligible = isDjPlaybackEligibleForXp(
            {
                source: "youtube",
                sourceId: "short",
                durationMs: 45000,
            },
            45000,
        );

        expect(eligible).toBeFalse();
    });

    it("should require meaningful playback before awarding dj xp", () => {
        const notEnough = isDjPlaybackEligibleForXp(
            {
                source: "youtube",
                sourceId: "set-1",
                durationMs: 180000,
            },
            60000,
        );

        const enough = isDjPlaybackEligibleForXp(
            {
                source: "youtube",
                sourceId: "set-1",
                durationMs: 180000,
            },
            144000,
        );

        expect(notEnough).toBeFalse();
        expect(enough).toBeTrue();
    });

    it("should throttle replay xp for the same dj media", () => {
        const options = getDjPlaybackXpOptions({
            source: "soundcloud",
            sourceId: "999",
        });

        expect(options.uniqueKey).toBe("dj:play:soundcloud:999");
        expect(options.cooldownMs).toBe(1800000);
    });
});

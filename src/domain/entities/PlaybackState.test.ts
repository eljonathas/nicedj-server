import { describe, it, expect } from "bun:test";
import { PlaybackState } from "./PlaybackState";
import { Track } from "./Track";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("PlaybackState Entity", () => {
    const track = Track.create({
        sourceId: "mock123",
        source: "youtube",
        title: "Mock Track",
        artist: "Mock Artist",
        durationMs: 100000, // 100 seconds
        thumbnailUrl: "http://thumb"
    });

    const djId = "dj-123";

    it("should start playing a track correctly", () => {
        const state = new PlaybackState();
        state.play(track, djId, 1000);

        expect(state.track?.id).toBe(track.id);
        expect(state.djId).toBe(djId);
        expect(state.isPaused).toBeFalse();
        expect(state.getCurrentPositionMs(1000)).toBe(0);
        expect(state.getCurrentPositionMs(2000)).toBe(1000); // 1 sec elapsed
    });

    it("should pause and resume correctly, keeping accurate offset", () => {
        const state = new PlaybackState();

        // Start at T=1000
        state.play(track, djId, 1000);

        // Pause at T=6000 (5 seconds elapsed)
        state.pause(6000);

        expect(state.isPaused).toBeTrue();
        expect(state.getCurrentPositionMs(6000)).toBe(5000);
        expect(state.getCurrentPositionMs(8000)).toBe(5000); // Should stay at 5000 while paused

        // Resume at T=10000
        state.resume(10000);

        expect(state.isPaused).toBeFalse();
        expect(state.getCurrentPositionMs(10000)).toBe(5000); // At exact resume moment
        expect(state.getCurrentPositionMs(12000)).toBe(7000); // 2 more seconds elapsed
    });

    it("should throw error if attempting to pause an already paused playback", () => {
        const state = new PlaybackState();
        state.play(track, djId, 1000);
        state.pause(2000);

        expect(() => state.pause(3000)).toThrow(InvalidDomainError);
    });

    it("should cap the position at the track's duration", () => {
        const state = new PlaybackState();
        state.play(track, djId, 1000);

        // Track is 100 seconds long. Check at T=200_000 (199 seconds elapsed)
        expect(state.getCurrentPositionMs(200000)).toBe(100000);
        expect(state.hasEnded(200000)).toBeTrue();
    });

    it("should stop correctly and clear state", () => {
        const state = new PlaybackState();
        state.play(track, djId, 1000);
        state.stop();

        expect(state.track).toBeNull();
        expect(state.djId).toBeNull();
        expect(state.isPaused).toBeFalse();
        expect(state.getCurrentPositionMs(2000)).toBe(0);
    });
});

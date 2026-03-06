import { describe, it, expect } from "bun:test";
import { XpCooldownTracker } from "./XpCooldownTracker";

describe("XpCooldownTracker", () => {
    it("should allow XP gain if no previous record", () => {
        const tracker = new XpCooldownTracker(60000);
        expect(tracker.canGainXp("u1")).toBeTrue();
    });

    it("should block XP gain within cooldown window", () => {
        const tracker = new XpCooldownTracker(60000);
        const now = Date.now();

        tracker.recordXpGain("u1", now);
        expect(tracker.canGainXp("u1", now + 30000)).toBeFalse();
    });

    it("should allow XP gain after cooldown expires", () => {
        const tracker = new XpCooldownTracker(60000);
        const now = Date.now();

        tracker.recordXpGain("u1", now);
        expect(tracker.canGainXp("u1", now + 60001)).toBeTrue();
    });
});

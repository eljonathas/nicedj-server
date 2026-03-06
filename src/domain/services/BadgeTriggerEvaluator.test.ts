import { describe, it, expect, beforeEach } from "bun:test";
import { BadgeTriggerEvaluator } from "./BadgeTriggerEvaluator";

describe("BadgeTriggerEvaluator", () => {
    let evaluator: BadgeTriggerEvaluator;

    beforeEach(() => {
        evaluator = new BadgeTriggerEvaluator();
        evaluator.registerAll([
            { badgeId: "badge-fans-1000", condition: "fans_count", threshold: 1000 },
            { badgeId: "badge-fans-2000", condition: "fans_count", threshold: 2000 },
            { badgeId: "badge-fans-5000", condition: "fans_count", threshold: 5000 },
            { badgeId: "badge-minutes-1000", condition: "minutes_played", threshold: 1000 },
            { badgeId: "badge-tracks-100", condition: "tracks_played", threshold: 100 },
            { badgeId: "badge-friends-100", condition: "friends_count", threshold: 100 },
            { badgeId: "badge-woots-1000", condition: "woots_received", threshold: 1000 },
        ]);
    });

    it("should return no badges if threshold not met", () => {
        const result = evaluator.evaluate("fans_count", 500, new Set());
        expect(result).toEqual([]);
    });

    it("should return matching badge when threshold is met", () => {
        const result = evaluator.evaluate("fans_count", 1000, new Set());
        expect(result).toEqual(["badge-fans-1000"]);
    });

    it("should return multiple badges when multiple thresholds are met", () => {
        const result = evaluator.evaluate("fans_count", 2500, new Set());
        expect(result).toEqual(["badge-fans-1000", "badge-fans-2000"]);
    });

    it("should skip already awarded badges", () => {
        const awarded = new Set(["badge-fans-1000"]);
        const result = evaluator.evaluate("fans_count", 2500, awarded);
        expect(result).toEqual(["badge-fans-2000"]);
    });

    it("should evaluate different conditions independently", () => {
        const result = evaluator.evaluate("minutes_played", 1500, new Set());
        expect(result).toEqual(["badge-minutes-1000"]);
    });

    it("should return empty for unregistered conditions", () => {
        const result = evaluator.evaluate("hours_listened", 999, new Set());
        expect(result).toEqual([]);
    });
});

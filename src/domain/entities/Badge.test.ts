import { describe, it, expect } from "bun:test";
import { Badge } from "./Badge";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("Badge", () => {
    it("should create a valid badge", () => {
        const badge = Badge.create({
            name: "First 100 Woots",
            description: "Received 100 woots on played tracks",
            imageUrl: "badge.png",
            triggerCondition: "total_woots_received",
            triggerThreshold: 100,
        });

        expect(badge.id).toBeDefined();
        expect(badge.name).toBe("First 100 Woots");
        expect(badge.triggerThreshold).toBe(100);
    });

    it("should throw on empty name", () => {
        expect(() => Badge.create({
            name: "  ",
            description: "test",
            imageUrl: "test",
            triggerCondition: "test",
            triggerThreshold: 1,
        })).toThrow(InvalidDomainError);
    });

    it("should throw on non-positive threshold", () => {
        expect(() => Badge.create({
            name: "Test",
            description: "test",
            imageUrl: "test",
            triggerCondition: "test",
            triggerThreshold: 0,
        })).toThrow(InvalidDomainError);
    });
});

import { describe, it, expect } from "bun:test";
import { Ban } from "./Ban";

describe("Ban", () => {
    it("should create a temporary ban", () => {
        const ban = Ban.create({
            roomId: "r1",
            userId: "user1",
            moderatorId: "mod1",
            reason: "Spam",
            durationMs: 3600000,
        });

        expect(ban.isActive()).toBeTrue();
        expect(ban.expiresAt).not.toBeNull();
    });

    it("should create a permanent ban", () => {
        const ban = Ban.create({
            roomId: "r1",
            userId: "user1",
            moderatorId: "mod1",
            reason: "Abuse",
        });

        expect(ban.isActive()).toBeTrue();
        expect(ban.expiresAt).toBeNull();
    });

    it("should expire correctly", () => {
        const ban = new Ban("b1", "r1", "user1", "mod1", "test", new Date(Date.now() - 1000));
        expect(ban.isActive()).toBeFalse();
    });
});

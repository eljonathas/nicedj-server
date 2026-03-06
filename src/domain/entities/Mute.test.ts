import { describe, it, expect } from "bun:test";
import { Mute } from "./Mute";

describe("Mute", () => {
    it("should create a timed mute", () => {
        const mute = Mute.create({
            roomId: "r1",
            userId: "user1",
            moderatorId: "mod1",
            reason: "Excessive caps",
            durationMs: 300000,
        });

        expect(mute.isActive()).toBeTrue();
    });

    it("should expire correctly", () => {
        const mute = new Mute("m1", "r1", "user1", "mod1", "test", new Date(Date.now() - 1000));
        expect(mute.isActive()).toBeFalse();
    });
});

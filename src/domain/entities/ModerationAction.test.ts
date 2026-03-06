import { describe, it, expect } from "bun:test";
import { ModerationAction } from "./ModerationAction";

describe("ModerationAction", () => {
    it("should create a moderation action", () => {
        const action = ModerationAction.create({
            roomId: "r1",
            moderatorId: "mod1",
            targetUserId: "user1",
            action: "ban",
            reason: "Spamming",
            durationMs: 3600000,
        });

        expect(action.id).toBeDefined();
        expect(action.action).toBe("ban");
        expect(action.isPermanent).toBeFalse();
    });

    it("should detect permanent actions", () => {
        const action = ModerationAction.create({
            roomId: "r1",
            moderatorId: "mod1",
            targetUserId: "user1",
            action: "ban",
            reason: "Abuse",
        });

        expect(action.isPermanent).toBeTrue();
    });

    it("should detect expired actions", () => {
        const action = new ModerationAction(
            "a1", "r1", "mod1", "user1", "mute", "test",
            1000, new Date(Date.now() - 2000)
        );

        expect(action.isExpired(Date.now())).toBeTrue();
    });
});

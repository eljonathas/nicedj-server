import { describe, it, expect } from "bun:test";
import { Vote } from "./Vote";

describe("Vote", () => {
    it("should create a vote", () => {
        const vote = Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" });
        expect(vote.type).toBe("woot");
        expect(vote.userId).toBe("u1");
    });

    it("should store all properties correctly", () => {
        const vote = Vote.create({ userId: "u2", roomId: "r2", trackId: "t2", type: "meh" });
        expect(vote.roomId).toBe("r2");
        expect(vote.trackId).toBe("t2");
        expect(vote.type).toBe("meh");
        expect(vote.createdAt).toBeInstanceOf(Date);
    });
});

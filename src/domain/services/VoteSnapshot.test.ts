import { describe, it, expect } from "bun:test";
import { Vote } from "../entities/Vote";
import { VoteSnapshot } from "./VoteSnapshot";

describe("VoteSnapshot", () => {
    it("should aggregate votes correctly", () => {
        const snapshot = new VoteSnapshot();

        snapshot.addVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.addVote(Vote.create({ userId: "u2", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.addVote(Vote.create({ userId: "u3", roomId: "r1", trackId: "t1", type: "meh" }));
        snapshot.addVote(Vote.create({ userId: "u4", roomId: "r1", trackId: "t1", type: "grab" }));

        expect(snapshot.woots).toBe(2);
        expect(snapshot.mehs).toBe(1);
        expect(snapshot.grabs).toBe(1);
        expect(snapshot.totalVotes).toBe(4);
    });

    it("should replace a user's vote if they vote again", () => {
        const snapshot = new VoteSnapshot();
        snapshot.addVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.addVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "meh" }));

        expect(snapshot.woots).toBe(0);
        expect(snapshot.mehs).toBe(1);
        expect(snapshot.totalVotes).toBe(1);
    });

    it("should clear all votes on reset", () => {
        const snapshot = new VoteSnapshot();
        snapshot.addVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.reset();

        expect(snapshot.totalVotes).toBe(0);
    });

    it("should serialize to JSON", () => {
        const snapshot = new VoteSnapshot();
        snapshot.addVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.addVote(Vote.create({ userId: "u2", roomId: "r1", trackId: "t1", type: "grab" }));

        const json = snapshot.toJSON();
        expect(json).toEqual({ woots: 1, mehs: 0, grabs: 1, wootUserIds: ["u1"] });
    });
});

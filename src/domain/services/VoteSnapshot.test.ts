import { describe, it, expect } from "bun:test";
import { Vote } from "../entities/Vote";
import { VoteSnapshot } from "./VoteSnapshot";

describe("VoteSnapshot", () => {
    it("should aggregate reactions and grabs independently", () => {
        const snapshot = new VoteSnapshot();

        snapshot.setReactionVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.setReactionVote(Vote.create({ userId: "u2", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.setReactionVote(Vote.create({ userId: "u3", roomId: "r1", trackId: "t1", type: "meh" }));
        snapshot.setGrab("u1", "playlist-1");
        snapshot.setGrab("u4", "playlist-2");

        expect(snapshot.woots).toBe(2);
        expect(snapshot.mehs).toBe(1);
        expect(snapshot.grabs).toBe(2);
        expect(snapshot.totalVotes).toBe(5);
    });

    it("should replace only the reaction vote when a user votes again", () => {
        const snapshot = new VoteSnapshot();
        snapshot.setReactionVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.setGrab("u1", "playlist-1");
        snapshot.setReactionVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "meh" }));

        expect(snapshot.woots).toBe(0);
        expect(snapshot.mehs).toBe(1);
        expect(snapshot.grabs).toBe(1);
        expect(snapshot.totalVotes).toBe(2);
    });

    it("should clear all votes on reset", () => {
        const snapshot = new VoteSnapshot();
        snapshot.setReactionVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.setGrab("u1", "playlist-1");
        snapshot.reset();

        expect(snapshot.totalVotes).toBe(0);
    });

    it("should serialize to JSON", () => {
        const snapshot = new VoteSnapshot();
        snapshot.setReactionVote(Vote.create({ userId: "u1", roomId: "r1", trackId: "t1", type: "woot" }));
        snapshot.setReactionVote(Vote.create({ userId: "u3", roomId: "r1", trackId: "t1", type: "meh" }));
        snapshot.setGrab("u2", "playlist-1");

        const json = snapshot.toJSON();
        expect(json).toEqual({
            woots: 1,
            mehs: 1,
            grabs: 1,
            wootUserIds: ["u1"],
        });
    });
});

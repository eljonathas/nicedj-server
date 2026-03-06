import { describe, it, expect } from "bun:test";
import { RoomPlaybackManager } from "./RoomPlaybackManager";
import { Playlist } from "../entities/Playlist";
import { Track } from "../entities/Track";

describe("RoomPlaybackManager Service", () => {
    const trackA = Track.create({ sourceId: "A", source: "youtube", title: "Track A", artist: "DJ A", durationMs: 10000, thumbnailUrl: "T" });
    const trackB = Track.create({ sourceId: "B", source: "youtube", title: "Track B", artist: "DJ B", durationMs: 20000, thumbnailUrl: "T" });

    it("should successfully progress the queue between two DJs", () => {
        const manager = new RoomPlaybackManager();

        const playlistA = new Playlist("p1", "dj-A", "DJ A Jams");
        playlistA.addTrack(trackA);

        const playlistB = new Playlist("p2", "dj-B", "DJ B Jams");
        playlistB.addTrack(trackB);

        manager.registerUserPlaylist("dj-A", playlistA);
        manager.registerUserPlaylist("dj-B", playlistB);

        manager.joinDjQueue("dj-A");
        manager.joinDjQueue("dj-B");

        // Force a skip to trigger first play
        manager.skipCurrentTrack(1000);

        // DJ A should be playing Track A
        expect(manager.state.djId).toBe("dj-A");
        expect(manager.state.track?.sourceId).toBe("A");

        // Simulate 5 seconds pass 
        manager.tick(6000); // 1000 + 5000 = 6000
        expect(manager.state.djId).toBe("dj-A"); // Still playing

        // Simulate 11 seconds total pass (exceeding Track A's 10000ms duration)
        manager.tick(12000);

        // Queue should automatically cycle to DJ B playing Track B
        expect(manager.state.djId).toBe("dj-B");
        expect(manager.state.track?.sourceId).toBe("B");
        expect(manager.state.startedAtServerMs).toBe(12000);
    });

    it("should remove DJ from queue if their playlist is empty when it's their turn", () => {
        const manager = new RoomPlaybackManager();

        const playlistA = new Playlist("p1", "dj-A", "Empty");
        manager.registerUserPlaylist("dj-A", playlistA);
        manager.joinDjQueue("dj-A");

        manager.skipCurrentTrack(1000);

        // state should be stopped because the only DJ had no tracks
        expect(manager.state.djId).toBeNull();
        expect(manager.state.track).toBeNull();
        expect(manager.djQueue.length).toBe(0); // DJ A removed
    });
});

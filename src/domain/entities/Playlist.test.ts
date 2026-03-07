import { describe, it, expect } from "bun:test";
import { Playlist } from "./Playlist";
import { Track } from "./Track";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("Playlist Entity", () => {
    const track1 = Track.create({ sourceId: "1", source: "youtube", title: "A", artist: "B", durationMs: 1000, thumbnailUrl: "C" });
    const track2 = Track.create({ sourceId: "2", source: "youtube", title: "X", artist: "Y", durationMs: 2000, thumbnailUrl: "Z" });

    it("should manage tracks correctly", () => {
        const playlist = new Playlist("p1", "u1", "My Jams");
        expect(playlist.name).toBe("My Jams");

        playlist.addTrack(track1);
        playlist.addTrack(track2);

        expect(playlist.tracks.length).toBe(2);
        expect(playlist.getNextTrack()?.id).toBe(track1.id);
    });

    it("should cyclicly rotate tracks when calling rotateTrack", () => {
        const playlist = new Playlist("p1", "u1", "My Jams");
        playlist.addTrack(track1);
        playlist.addTrack(track2);

        playlist.rotateTrack();

        expect(playlist.getNextTrack()?.id).toBe(track2.id); // Track 2 is now first
        expect(playlist.tracks[1]?.id).toBe(track1.id); // Track 1 went to bottom
    });

    it("should throw error if name is empty", () => {
        expect(() => new Playlist("1", "1", "")).toThrow(InvalidDomainError);
    });
});

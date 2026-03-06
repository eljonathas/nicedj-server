import { describe, it, expect } from "bun:test";
import { Track } from "./Track";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("Track Entity", () => {
    it("should create a valid track", () => {
        const track = Track.create({
            sourceId: "dQw4w9WgXcQ",
            source: "youtube",
            title: "Never Gonna Give You Up",
            artist: "Rick Astley",
            durationMs: 212000,
            thumbnailUrl: "http://thumb"
        });

        expect(track.id).toBeDefined();
        expect(track.sourceId).toBe("dQw4w9WgXcQ");
        expect(track.durationMs).toBe(212000);
    });

    it("should throw if duration is 0 or negative", () => {
        expect(() => {
            Track.create({
                sourceId: "test",
                source: "soundcloud",
                title: "Test",
                artist: "Test",
                durationMs: 0,
                thumbnailUrl: "http://thumb"
            });
        }).toThrow(InvalidDomainError);
    });

    it("should throw if title is empty", () => {
        expect(() => {
            Track.create({
                sourceId: "test",
                source: "soundcloud",
                title: "   ",
                artist: "Test",
                durationMs: 1000,
                thumbnailUrl: "http://thumb"
            });
        }).toThrow(InvalidDomainError);
    });
});

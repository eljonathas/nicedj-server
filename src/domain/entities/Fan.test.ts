import { describe, it, expect } from "bun:test";
import { Fan } from "./Fan";

describe("Fan", () => {
    it("should create a fan relationship", () => {
        const fan = Fan.create({ followerId: "u1", followeeId: "u2" });
        expect(fan.id).toBeDefined();
        expect(fan.followerId).toBe("u1");
        expect(fan.followeeId).toBe("u2");
        expect(fan.createdAt).toBeInstanceOf(Date);
    });

    it("should throw when trying to follow yourself", () => {
        expect(() => Fan.create({ followerId: "u1", followeeId: "u1" })).toThrow("Cannot follow yourself");
    });
});

import { describe, it, expect } from "bun:test";
import { Friendship } from "./Friendship";

describe("Friendship", () => {
    it("should create a pending friendship request", () => {
        const friendship = Friendship.create({ requesterId: "u1", receiverId: "u2" });
        expect(friendship.id).toBeDefined();
        expect(friendship.requesterId).toBe("u1");
        expect(friendship.receiverId).toBe("u2");
        expect(friendship.status).toBe("pending");
        expect(friendship.isActive).toBeFalse();
    });

    it("should throw when sending request to yourself", () => {
        expect(() => Friendship.create({ requesterId: "u1", receiverId: "u1" }))
            .toThrow("Cannot send a friend request to yourself");
    });

    it("should accept a pending request", () => {
        const friendship = Friendship.create({ requesterId: "u1", receiverId: "u2" });
        friendship.accept();

        expect(friendship.status).toBe("accepted");
        expect(friendship.isActive).toBeTrue();
    });

    it("should reject a pending request", () => {
        const friendship = Friendship.create({ requesterId: "u1", receiverId: "u2" });
        friendship.reject();

        expect(friendship.status).toBe("rejected");
        expect(friendship.isActive).toBeFalse();
    });

    it("should not accept an already accepted request", () => {
        const friendship = Friendship.create({ requesterId: "u1", receiverId: "u2" });
        friendship.accept();

        expect(() => friendship.accept()).toThrow("Can only accept a pending request");
    });

    it("should not reject an already rejected request", () => {
        const friendship = Friendship.create({ requesterId: "u1", receiverId: "u2" });
        friendship.reject();

        expect(() => friendship.reject()).toThrow("Can only reject a pending request");
    });
});

import { describe, it, expect } from "bun:test";
import { RoomQueue } from "./RoomQueue";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("RoomQueue Entity", () => {
    it("should allow a user to join the queue", () => {
        const queue = new RoomQueue(50);
        queue.join("dj-1");
        expect(queue.length).toBe(1);
        expect(queue.peekCurrentDj()).toBe("dj-1");
    });

    it("should not allow the same user to join twice", () => {
        const queue = new RoomQueue(50);
        queue.join("dj-1");
        expect(() => queue.join("dj-1")).toThrow(InvalidDomainError);
    });

    it("should properly rotate the DJ cycle", () => {
        const queue = new RoomQueue(50);
        queue.join("dj-1");
        queue.join("dj-2");
        queue.join("dj-3");

        expect(queue.peekCurrentDj()).toBe("dj-1");

        queue.rotateTime();

        expect(queue.peekCurrentDj()).toBe("dj-2");
        expect(queue.queue[2]).toBe("dj-1"); // Moved to back
    });

    it("should throw when trying to join a full queue", () => {
        const queue = new RoomQueue(2); // capacity of 2
        queue.join("dj-1");
        queue.join("dj-2");
        expect(() => queue.join("dj-3")).toThrow(InvalidDomainError);
    });

    it("should allow a DJ to be moved by moderation", () => {
        const queue = new RoomQueue(50);
        queue.join("dj-1");
        queue.join("dj-2");
        queue.join("dj-3");

        queue.moveUser("dj-3", 0); // Mod moves dj-3 to top

        expect(queue.peekCurrentDj()).toBe("dj-3");
        expect(queue.queue[1]).toBe("dj-1");
        expect(queue.queue[2]).toBe("dj-2");
    });
});

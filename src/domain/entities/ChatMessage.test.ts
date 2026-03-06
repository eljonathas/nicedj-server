import { describe, it, expect } from "bun:test";
import { ChatMessage } from "./ChatMessage";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("ChatMessage Entity", () => {
    it("should create a valid chat message", () => {
        const msg = ChatMessage.create({
            roomId: "room-id",
            userId: "user-id",
            content: "Hello everyone!",
        });

        expect(msg.id).toBeDefined();
        expect(msg.roomId).toBe("room-id");
        expect(msg.userId).toBe("user-id");
        expect(msg.content).toBe("Hello everyone!");
        expect(msg.timestamp).toBeInstanceOf(Date);
    });

    it("should format string replacing excess spaces without violating domain", () => {
        const msg = ChatMessage.create({
            roomId: "room-id",
            userId: "user-id",
            content: "  Hello     world!  ",
        });

        expect(msg.content).toBe("Hello world!");
    });

    it("should throw error if message is empty after trimming", () => {
        expect(() => {
            ChatMessage.create({
                roomId: "room-id",
                userId: "user-id",
                content: "   ",
            });
        }).toThrow(InvalidDomainError);
    });

    it("should throw error if message is too long (above 255 chars)", () => {
        const longString = "a".repeat(256);
        expect(() => {
            ChatMessage.create({
                roomId: "room-id",
                userId: "user-id",
                content: longString,
            });
        }).toThrow(InvalidDomainError);
    });
});

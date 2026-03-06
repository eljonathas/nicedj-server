import { describe, it, expect } from "bun:test";
import { Room } from "./Room";
import { InvalidDomainError } from "../errors/InvalidDomainError";

describe("Room Entity", () => {
    const defaultProps = {
        name: "Electro Vibes",
        slug: "electro-vibes",
        description: "Best electro room",
        ownerId: "user-123",
        capacity: 200,
        isPrivate: false,
    };

    it("should create a room successfully", () => {
        const room = Room.create(defaultProps);

        expect(room.id).toBeDefined();
        expect(room.name).toBe("Electro Vibes");
        expect(room.slug).toBe("electro-vibes");
        expect(room.capacity).toBe(200);
        expect(room.activeUsersCount).toBe(0);
    });

    it("should throw error if name is too short", () => {
        expect(() => {
            Room.create({ ...defaultProps, name: "El" });
        }).toThrow(InvalidDomainError);
    });

    it("should throw error if capacity is less than 2", () => {
        expect(() => {
            Room.create({ ...defaultProps, capacity: 1 });
        }).toThrow(InvalidDomainError);
    });

    it("should allow a user to join", () => {
        const room = Room.create(defaultProps);
        room.joinUser("user-456");

        expect(room.activeUsersCount).toBe(1);
        expect(room.hasUser("user-456")).toBeTrue();
    });

    it("should not allow the same user to join twice", () => {
        const room = Room.create(defaultProps);
        room.joinUser("user-456");

        expect(() => room.joinUser("user-456")).toThrow(InvalidDomainError);
        expect(room.activeUsersCount).toBe(1);
    });

    it("should throw error if room is full", () => {
        const room = Room.create({ ...defaultProps, capacity: 2 });
        room.joinUser("user-1");
        room.joinUser("user-2");

        expect(() => room.joinUser("user-3")).toThrow(InvalidDomainError);
    });

    it("should allow a user to leave", () => {
        const room = Room.create(defaultProps);
        room.joinUser("user-1");
        room.leaveUser("user-1");

        expect(room.activeUsersCount).toBe(0);
        expect(room.hasUser("user-1")).toBeFalse();
    });

    it("should not affect count if a non-member tries to leave", () => {
        const room = Room.create(defaultProps);
        room.joinUser("user-1");
        room.leaveUser("user-999");

        expect(room.activeUsersCount).toBe(1);
    });
});

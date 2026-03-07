import { describe, expect, it } from "bun:test";
import { canAccessRoom, getRoomPermissionErrorMessage } from "./roomAccess";

describe("roomAccess", () => {
    it("allows public rooms for anonymous users and protects private rooms", () => {
        expect(canAccessRoom({ ownerId: "owner-1", isPrivate: false }, null, false)).toBeTrue();
        expect(canAccessRoom({ ownerId: "owner-1", isPrivate: true }, null, false)).toBeFalse();
    });

    it("allows private rooms for owners or explicit room roles", () => {
        expect(canAccessRoom({ ownerId: "owner-1", isPrivate: true }, "owner-1", false)).toBeTrue();
        expect(canAccessRoom({ ownerId: "owner-1", isPrivate: true }, "guest-1", true)).toBeTrue();
        expect(canAccessRoom({ ownerId: "owner-1", isPrivate: true }, "guest-1", false)).toBeFalse();
    });

    it("maps chat moderation permissions to clear error messages", () => {
        expect(getRoomPermissionErrorMessage("clear_chat")).toBe("You cannot clear the room chat");
        expect(getRoomPermissionErrorMessage("mute_user")).toBe("You cannot mute users in this room");
    });
});

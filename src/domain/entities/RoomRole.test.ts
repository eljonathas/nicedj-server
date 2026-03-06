import { describe, it, expect } from "bun:test";
import { RoomRole } from "./RoomRole";

describe("RoomRole Entity", () => {
    it("should correctly identify permissions for a bouncer", () => {
        const role = new RoomRole("user-1", "room-1", "bouncer");

        expect(role.hasPermission("send_chat")).toBeTrue();
        expect(role.hasPermission("skip_others")).toBeTrue();
        expect(role.hasPermission("mute_user")).toBeTrue();
        expect(role.hasPermission("kick_user")).toBeTrue();
        expect(role.hasPermission("ban_user")).toBeFalse();
        expect(role.hasPermission("manage_room")).toBeFalse();
    });

    it("host should have all permissions", () => {
        const role = new RoomRole("user-1", "room-1", "host");

        expect(role.hasPermission("delete_room")).toBeTrue();
        expect(role.hasPermission("manage_room")).toBeTrue();
        expect(role.hasPermission("ban_user")).toBeTrue();
    });

    it("guest should have no permissions", () => {
        const role = new RoomRole("user-1", "room-1", "guest");

        expect(role.hasPermission("send_chat")).toBeFalse();
        expect(role.hasPermission("vote")).toBeFalse();
    });

    it("should check hierarchy with isAtLeast", () => {
        const mod = new RoomRole("user-1", "room-1", "moderator");

        expect(mod.isAtLeast("user")).toBeTrue();
        expect(mod.isAtLeast("bouncer")).toBeTrue();
        expect(mod.isAtLeast("moderator")).toBeTrue();
        expect(mod.isAtLeast("manager")).toBeFalse();
        expect(mod.isAtLeast("host")).toBeFalse();
    });

    it("should return correct role hierarchy", () => {
        const hierarchy = RoomRole.getRoleHierarchy();
        expect(hierarchy[0]).toBe("guest");
        expect(hierarchy[hierarchy.length - 1]).toBe("host");
        expect(hierarchy.length).toBe(8);
    });
});

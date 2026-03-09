import { describe, it, expect } from "bun:test";
import { RoomRole, normalizeRoomRoleName } from "./RoomRole";

describe("RoomRole Entity", () => {
    it("should correctly identify permissions for a coordinator", () => {
        const role = new RoomRole("user-1", "room-1", "coordinator");

        expect(role.hasPermission("send_chat")).toBeTrue();
        expect(role.hasPermission("skip_others")).toBeTrue();
        expect(role.hasPermission("mute_user")).toBeTrue();
        expect(role.hasPermission("kick_user")).toBeFalse();
        expect(role.hasPermission("ban_user")).toBeFalse();
        expect(role.hasPermission("manage_emojis")).toBeTrue();
        expect(role.hasPermission("manage_roles")).toBeTrue();
        expect(role.hasPermission("manage_queue")).toBeTrue();
        expect(role.hasPermission("manage_room")).toBeFalse();
    });

    it("should allow resident DJs to bypass queue lock", () => {
        const role = new RoomRole("user-1", "room-1", "resident_dj");

        expect(role.hasPermission("join_queue")).toBeTrue();
        expect(role.hasPermission("bypass_queue_lock")).toBeTrue();
        expect(role.hasPermission("manage_queue")).toBeFalse();
    });

    it("host should have all permissions", () => {
        const role = new RoomRole("user-1", "room-1", "host");

        expect(role.hasPermission("delete_room")).toBeTrue();
        expect(role.hasPermission("manage_room")).toBeTrue();
        expect(role.hasPermission("ban_user")).toBeTrue();
        expect(role.hasPermission("view_audit_logs")).toBeTrue();
    });

    it("guest should have no permissions", () => {
        const role = new RoomRole("user-1", "room-1", "guest");

        expect(role.hasPermission("send_chat")).toBeFalse();
        expect(role.hasPermission("vote")).toBeFalse();
    });

    it("should check hierarchy with isAtLeast", () => {
        const manager = new RoomRole("user-1", "room-1", "manager");

        expect(manager.isAtLeast("user")).toBeTrue();
        expect(manager.isAtLeast("coordinator")).toBeTrue();
        expect(manager.isAtLeast("manager")).toBeTrue();
        expect(manager.isAtLeast("cohost")).toBeFalse();
        expect(manager.isAtLeast("host")).toBeFalse();
    });

    it("should return correct role hierarchy", () => {
        const hierarchy = RoomRole.getRoleHierarchy();
        expect(hierarchy[0]).toBe("guest");
        expect(hierarchy[hierarchy.length - 1]).toBe("host");
        expect(hierarchy.length).toBe(7);
    });

    it("should normalize legacy and missing room roles", () => {
        expect(normalizeRoomRoleName("moderator")).toBe("coordinator");
        expect(normalizeRoomRoleName("bouncer")).toBe("coordinator");
        expect(normalizeRoomRoleName(null)).toBe("user");
        expect(normalizeRoomRoleName(undefined, { isRoomOwner: true })).toBe("host");
    });

    it("should only allow higher roles to manage lower roles", () => {
        expect(RoomRole.canManage("host", "cohost")).toBeTrue();
        expect(RoomRole.canManage("manager", "coordinator")).toBeTrue();
        expect(RoomRole.canManage("cohost", "cohost")).toBeFalse();
        expect(RoomRole.canManage("resident_dj", "user")).toBeTrue();
        expect(RoomRole.canManage("coordinator", "manager")).toBeFalse();
    });

    it("should restrict which roles each staff level can assign", () => {
        expect(RoomRole.canAssignRole("coordinator", "resident_dj")).toBeTrue();
        expect(RoomRole.canAssignRole("coordinator", "coordinator")).toBeFalse();
        expect(RoomRole.canAssignRole("manager", "coordinator")).toBeTrue();
        expect(RoomRole.canAssignRole("manager", "manager")).toBeFalse();
        expect(RoomRole.canAssignRole("cohost", "manager")).toBeTrue();
        expect(RoomRole.canAssignRole("cohost", "cohost")).toBeFalse();
        expect(RoomRole.canAssignRole("host", "cohost")).toBeTrue();
        expect(RoomRole.canAssignRole("host", "host")).toBeFalse();
    });
});

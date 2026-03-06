export type RoomRoleName = "guest" | "user" | "resident_dj" | "bouncer" | "moderator" | "manager" | "cohost" | "host";

export type Permission =
    | "send_chat"
    | "join_queue"
    | "vote"
    | "skip_self"
    | "skip_others"
    | "mute_user"
    | "ban_user"
    | "kick_user"
    | "clear_chat"
    | "manage_queue"
    | "manage_roles"
    | "manage_room"
    | "delete_room";

const ROLE_HIERARCHY: RoomRoleName[] = [
    "guest",
    "user",
    "resident_dj",
    "bouncer",
    "moderator",
    "manager",
    "cohost",
    "host",
];

const ROLE_PERMISSIONS: Record<RoomRoleName, Permission[]> = {
    guest: [],
    user: ["send_chat", "join_queue", "vote", "skip_self"],
    resident_dj: ["send_chat", "join_queue", "vote", "skip_self"],
    bouncer: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user"],
    moderator: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue"],
    manager: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_roles"],
    cohost: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_roles", "manage_room"],
    host: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_roles", "manage_room", "delete_room"],
};

export class RoomRole {
    constructor(
        public readonly userId: string,
        public readonly roomId: string,
        public readonly role: RoomRoleName
    ) { }

    hasPermission(permission: Permission): boolean {
        return ROLE_PERMISSIONS[this.role].includes(permission);
    }

    isAtLeast(roleName: RoomRoleName): boolean {
        return ROLE_HIERARCHY.indexOf(this.role) >= ROLE_HIERARCHY.indexOf(roleName);
    }

    static getPermissionsForRole(role: RoomRoleName): Permission[] {
        return [...ROLE_PERMISSIONS[role]];
    }

    static getRoleHierarchy(): RoomRoleName[] {
        return [...ROLE_HIERARCHY];
    }
}

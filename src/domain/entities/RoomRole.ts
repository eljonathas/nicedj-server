export type RoomRoleName =
    | "guest"
    | "user"
    | "resident_dj"
    | "coordinator"
    | "manager"
    | "cohost"
    | "host";

const LEGACY_ROLE_ALIASES = {
    bouncer: "coordinator",
    moderator: "coordinator",
} as const;

export type Permission =
    | "send_chat"
    | "join_queue"
    | "bypass_queue_lock"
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
    "coordinator",
    "manager",
    "cohost",
    "host",
];

const ROLE_PERMISSIONS: Record<RoomRoleName, Permission[]> = {
    guest: [],
    user: ["send_chat", "join_queue", "vote", "skip_self"],
    resident_dj: ["send_chat", "join_queue", "bypass_queue_lock", "vote", "skip_self"],
    coordinator: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "clear_chat"],
    manager: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue"],
    cohost: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_roles", "manage_room"],
    host: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_roles", "manage_room", "delete_room"],
};

export function normalizeRoomRoleName(
    value: string | null | undefined,
    options: { fallback?: RoomRoleName; isRoomOwner?: boolean } = {}
): RoomRoleName {
    if (options.isRoomOwner) {
        return "host";
    }

    const normalized = value?.trim().toLowerCase();

    if (!normalized) {
        return options.fallback ?? "user";
    }

    if (normalized in LEGACY_ROLE_ALIASES) {
        return LEGACY_ROLE_ALIASES[normalized as keyof typeof LEGACY_ROLE_ALIASES];
    }

    if (ROLE_HIERARCHY.includes(normalized as RoomRoleName)) {
        return normalized as RoomRoleName;
    }

    return options.fallback ?? "user";
}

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

    static normalize(value: string | null | undefined, options: { fallback?: RoomRoleName; isRoomOwner?: boolean } = {}) {
        return normalizeRoomRoleName(value, options);
    }

    static canManage(actorRole: RoomRoleName, targetRole: RoomRoleName) {
        return ROLE_HIERARCHY.indexOf(actorRole) > ROLE_HIERARCHY.indexOf(targetRole);
    }
}

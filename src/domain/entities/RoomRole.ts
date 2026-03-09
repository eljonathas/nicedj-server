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
    | "manage_emojis"
    | "manage_roles"
    | "manage_room"
    | "view_audit_logs"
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
    coordinator: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "clear_chat", "manage_queue", "manage_emojis", "manage_roles"],
    manager: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_emojis", "manage_roles"],
    cohost: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_emojis", "manage_roles", "manage_room", "view_audit_logs"],
    host: ["send_chat", "join_queue", "vote", "skip_self", "skip_others", "mute_user", "kick_user", "ban_user", "clear_chat", "manage_queue", "manage_emojis", "manage_roles", "manage_room", "view_audit_logs", "delete_room"],
};

const ROLE_ASSIGNABLE_ROLES: Record<RoomRoleName, RoomRoleName[]> = {
    guest: [],
    user: [],
    resident_dj: [],
    coordinator: ["user", "resident_dj"],
    manager: ["user", "resident_dj", "coordinator"],
    cohost: ["user", "resident_dj", "coordinator", "manager"],
    host: ["user", "resident_dj", "coordinator", "manager", "cohost"],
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

    static getAssignableRoles(actorRole: RoomRoleName) {
        return [...ROLE_ASSIGNABLE_ROLES[actorRole]];
    }

    static canAssignRole(actorRole: RoomRoleName, targetRole: RoomRoleName) {
        return ROLE_ASSIGNABLE_ROLES[actorRole].includes(targetRole);
    }
}

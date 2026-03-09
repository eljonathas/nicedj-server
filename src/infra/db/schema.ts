import {
    pgTable,
    varchar,
    integer,
    timestamp,
    boolean,
    jsonb,
    index,
    uniqueIndex,
} from "drizzle-orm/pg-core";

export const usersTable = pgTable("users", {
    id: varchar("id", { length: 36 }).primaryKey(),
    username: varchar("username", { length: 50 }).notNull().unique(),
    email: varchar("email", { length: 150 }).notNull().unique(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    avatar: varchar("avatar", { length: 255 }),
    platformRole: varchar("platform_role", { length: 30 }),
    level: integer("level").default(1).notNull(),
    xp: integer("xp").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const roomsTable = pgTable("rooms", {
    id: varchar("id", { length: 36 }).primaryKey(),
    name: varchar("name", { length: 150 }).notNull(),
    slug: varchar("slug", { length: 150 }).notNull().unique(),
    description: varchar("description", { length: 500 }).notNull(),
    ownerId: varchar("owner_id", { length: 36 })
        .references(() => usersTable.id)
        .notNull(),
    capacity: integer("capacity").default(200).notNull(),
    isPrivate: boolean("is_private").default(false).notNull(),
    queueLocked: boolean("queue_locked").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const roomRolesTable = pgTable(
    "room_roles",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        role: varchar("role", { length: 30 }).notNull(),
        assignedAt: timestamp("assigned_at").defaultNow().notNull(),
    },
    (t) => [uniqueIndex("room_roles_user_room_idx").on(t.userId, t.roomId)],
);

export const roomQueueRestrictionsTable = pgTable(
    "room_queue_restrictions",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        actorId: varchar("actor_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        reason: varchar("reason", { length: 500 }).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [
        uniqueIndex("room_queue_restrictions_room_user_idx").on(
            t.roomId,
            t.userId,
        ),
        index("room_queue_restrictions_room_idx").on(t.roomId, t.createdAt),
    ],
);

export const roomCustomEmojisTable = pgTable(
    "room_custom_emojis",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        shortcode: varchar("shortcode", { length: 32 }).notNull(),
        imageUrl: varchar("image_url", { length: 500 }).notNull(),
        createdById: varchar("created_by_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [
        uniqueIndex("room_custom_emojis_room_shortcode_idx").on(
            t.roomId,
            t.shortcode,
        ),
        index("room_custom_emojis_room_idx").on(t.roomId, t.createdAt),
    ],
);

export const playlistsTable = pgTable(
    "playlists",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        name: varchar("name", { length: 150 }).notNull(),
        isActive: boolean("is_active").default(false).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at").defaultNow().notNull(),
    },
    (t) => [index("playlists_user_id_idx").on(t.userId)],
);

export const tracksTable = pgTable("tracks", {
    id: varchar("id", { length: 36 }).primaryKey(),
    sourceId: varchar("source_id", { length: 255 }).notNull(),
    source: varchar("source", { length: 20 }).notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    artist: varchar("artist", { length: 200 }).notNull(),
    durationMs: integer("duration_ms").notNull(),
    thumbnailUrl: varchar("thumbnail_url", { length: 500 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const playlistTracksTable = pgTable(
    "playlist_tracks",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        playlistId: varchar("playlist_id", { length: 36 })
            .references(() => playlistsTable.id)
            .notNull(),
        trackId: varchar("track_id", { length: 36 })
            .references(() => tracksTable.id)
            .notNull(),
        position: integer("position").notNull(),
    },
    (t) => [index("playlist_tracks_playlist_idx").on(t.playlistId)],
);

export const votesTable = pgTable(
    "votes",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        trackId: varchar("track_id", { length: 36 })
            .references(() => tracksTable.id)
            .notNull(),
        type: varchar("type", { length: 10 }).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [
        uniqueIndex("votes_user_room_track_idx").on(
            t.userId,
            t.roomId,
            t.trackId,
        ),
    ],
);

export const chatMessagesTable = pgTable(
    "chat_messages",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        content: varchar("content", { length: 255 }).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [index("chat_messages_room_idx").on(t.roomId, t.createdAt)],
);

export const badgesTable = pgTable("badges", {
    id: varchar("id", { length: 36 }).primaryKey(),
    name: varchar("name", { length: 100 }).notNull().unique(),
    description: varchar("description", { length: 500 }).notNull(),
    imageUrl: varchar("image_url", { length: 500 }).notNull(),
    triggerCondition: varchar("trigger_condition", { length: 100 }).notNull(),
    triggerThreshold: integer("trigger_threshold").notNull(),
});

export const userBadgesTable = pgTable(
    "user_badges",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        badgeId: varchar("badge_id", { length: 36 })
            .references(() => badgesTable.id)
            .notNull(),
        awardedAt: timestamp("awarded_at").defaultNow().notNull(),
    },
    (t) => [uniqueIndex("user_badges_user_badge_idx").on(t.userId, t.badgeId)],
);

export const walletsTable = pgTable("wallets", {
    userId: varchar("user_id", { length: 36 })
        .references(() => usersTable.id)
        .primaryKey(),
    balance: integer("balance").default(0).notNull(),
    diamonds: integer("diamonds").default(0).notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const storeItemsTable = pgTable("store_items", {
    id: varchar("id", { length: 36 }).primaryKey(),
    name: varchar("name", { length: 150 }).notNull(),
    type: varchar("type", { length: 30 }).notNull(),
    price: integer("price").notNull(),
    imageUrl: varchar("image_url", { length: 500 }).notNull(),
    isAvailable: boolean("is_available").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const inventoryTable = pgTable(
    "inventory",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        storeItemId: varchar("store_item_id", { length: 36 })
            .references(() => storeItemsTable.id)
            .notNull(),
        equippedAt: timestamp("equipped_at"),
        purchasedAt: timestamp("purchased_at").defaultNow().notNull(),
    },
    (t) => [
        index("inventory_user_idx").on(t.userId),
        uniqueIndex("inventory_user_item_idx").on(t.userId, t.storeItemId),
    ],
);

export const transactionsTable = pgTable(
    "transactions",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        idempotencyKey: varchar("idempotency_key", { length: 255 })
            .notNull()
            .unique(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        type: varchar("type", { length: 20 }).notNull(),
        amount: integer("amount").notNull(),
        storeItemId: varchar("store_item_id", { length: 36 }).references(
            () => storeItemsTable.id,
        ),
        description: varchar("description", { length: 500 }).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [index("transactions_user_idx").on(t.userId, t.createdAt)],
);

export const progressionCooldownsTable = pgTable(
    "progression_cooldowns",
    {
        id: varchar("id", { length: 512 }).primaryKey(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        uniqueKey: varchar("unique_key", { length: 255 }).notNull(),
        expiresAt: timestamp("expires_at").notNull(),
        updatedAt: timestamp("updated_at").defaultNow().notNull(),
    },
    (t) => [index("progression_cooldowns_user_idx").on(t.userId, t.expiresAt)],
);

export const bansTable = pgTable(
    "bans",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        moderatorId: varchar("moderator_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        reason: varchar("reason", { length: 500 }).notNull(),
        expiresAt: timestamp("expires_at"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [index("bans_room_user_idx").on(t.roomId, t.userId)],
);

export const mutesTable = pgTable(
    "mutes",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        userId: varchar("user_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        moderatorId: varchar("moderator_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        reason: varchar("reason", { length: 500 }).notNull(),
        expiresAt: timestamp("expires_at").notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [index("mutes_room_user_idx").on(t.roomId, t.userId)],
);

export const auditLogsTable = pgTable(
    "audit_logs",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        roomId: varchar("room_id", { length: 36 })
            .references(() => roomsTable.id)
            .notNull(),
        actorId: varchar("actor_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        action: varchar("action", { length: 50 }).notNull(),
        targetId: varchar("target_id", { length: 36 }),
        details: jsonb("details").default({}).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [index("audit_logs_room_idx").on(t.roomId, t.createdAt)],
);

export const fansTable = pgTable(
    "fans",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        followerId: varchar("follower_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        followeeId: varchar("followee_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (t) => [
        uniqueIndex("fans_follower_followee_idx").on(
            t.followerId,
            t.followeeId,
        ),
        index("fans_followee_idx").on(t.followeeId),
    ],
);

export const friendshipsTable = pgTable(
    "friendships",
    {
        id: varchar("id", { length: 36 }).primaryKey(),
        requesterId: varchar("requester_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        receiverId: varchar("receiver_id", { length: 36 })
            .references(() => usersTable.id)
            .notNull(),
        status: varchar("status", { length: 20 }).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at").defaultNow().notNull(),
    },
    (t) => [
        uniqueIndex("friendships_requester_receiver_idx").on(
            t.requesterId,
            t.receiverId,
        ),
        index("friendships_receiver_idx").on(t.receiverId, t.status),
    ],
);

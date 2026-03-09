export type ManagedRoomRecord = {
    id: string;
    ownerId: string;
    name: string;
    slug: string;
    description: string;
    queueLocked: boolean;
};

export type RoomCustomEmojiRecord = {
    id: string;
    shortcode: string;
    imageUrl: string;
    createdById: string;
    createdByUsername: string | null;
    createdAt: Date;
};

export type RoomAuditLogRecord = {
    id: string;
    action: string;
    actorId: string;
    actorUsername: string | null;
    targetId: string | null;
    targetUsername: string | null;
    details: Record<string, unknown>;
    createdAt: Date;
};

export interface RoomManagementRepository {
    getRoom(roomId: string): Promise<ManagedRoomRecord | null>;
    userExists(userId: string): Promise<boolean>;
    findAssignedRole(userId: string, roomId: string): Promise<string | null>;
    setRole(input: {
        userId: string;
        roomId: string;
        role: string;
    }): Promise<void>;
    clearRole(userId: string, roomId: string): Promise<void>;
    listQueueRestrictionUserIds(roomId: string): Promise<string[]>;
    setQueueRestriction(input: {
        roomId: string;
        userId: string;
        actorId: string;
        reason: string;
    }): Promise<void>;
    clearQueueRestriction(roomId: string, userId: string): Promise<void>;
    listCustomEmojis(roomId: string): Promise<RoomCustomEmojiRecord[]>;
    findCustomEmojiById(
        roomId: string,
        emojiId: string,
    ): Promise<RoomCustomEmojiRecord | null>;
    findCustomEmojiByShortcode(
        roomId: string,
        shortcode: string,
    ): Promise<RoomCustomEmojiRecord | null>;
    createCustomEmoji(input: {
        roomId: string;
        shortcode: string;
        imageUrl: string;
        createdById: string;
    }): Promise<RoomCustomEmojiRecord>;
    deleteCustomEmoji(roomId: string, emojiId: string): Promise<void>;
    updateRoomSettings(
        roomId: string,
        input: { name: string; description: string; queueLocked: boolean },
    ): Promise<void>;
    writeAuditLog(input: {
        roomId: string;
        actorId: string;
        action: string;
        targetId?: string | null;
        details?: Record<string, unknown>;
    }): Promise<void>;
    listAuditLogs(roomId: string, limit: number): Promise<RoomAuditLogRecord[]>;
}

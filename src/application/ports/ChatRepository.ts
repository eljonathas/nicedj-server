export type ChatMessageRecord = {
    id: string;
    roomId: string;
    userId: string;
    username: string;
    avatar: string | null;
    platformRole: string | null;
    role: string | null;
    content: string;
    timestamp: Date;
};

export type ChatMessageLookup = {
    id: string;
    roomId: string;
    userId: string;
};

export interface ChatRepository {
    getRoomOwnerId(roomId: string): Promise<string | null>;
    listRoomMessages(
        roomId: string,
        limit: number,
        offset: number,
    ): Promise<ChatMessageRecord[]>;
    findMessage(
        roomId: string,
        messageId: string,
    ): Promise<ChatMessageLookup | null>;
    deleteMessage(roomId: string, messageId: string): Promise<void>;
    clearRoomMessages(roomId: string): Promise<void>;
}

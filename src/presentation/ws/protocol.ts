export interface WsMessage {
    type: "command" | "event" | "ack" | "error";
    event: string;
    requestId?: string;
    version: "v1";
    timestamp: string;
    payload: Record<string, unknown>;
}

export type ClientCommand =
    | "authenticate"
    | "join_room"
    | "leave_room"
    | "send_chat"
    | "join_queue"
    | "leave_queue"
    | "reorder_queue"
    | "enqueue_track"
    | "remove_from_playlist"
    | "reorder_playlist"
    | "vote"
    | "skip"
    | "pause"
    | "resume"
    | "ban_user"
    | "mute_user"
    | "kick_user"
    | "clear_chat"
    | "purchase_item"
    | "ping";

export type ServerEvent =
    | "user_joined"
    | "user_left"
    | "user_updated"
    | "message_created"
    | "message_deleted"
    | "chat_cleared"
    | "queue_joined"
    | "queue_left"
    | "queue_reordered"
    | "dj_changed"
    | "track_started"
    | "track_paused"
    | "track_resumed"
    | "track_skipped"
    | "playback_sync"
    | "vote_updated"
    | "votes_snapshot"
    | "settings_updated"
    | "room_state_snapshot"
    | "user_muted"
    | "user_banned"
    | "user_kicked"
    | "purchase_completed"
    | "inventory_updated"
    | "xp_updated"
    | "wallet_updated"
    | "level_up"
    | "badge_awarded"
    | "fan_added"
    | "fan_removed"
    | "friend_request_received"
    | "friend_request_accepted"
    | "friend_removed"
    | "pong"
    | "error";

export interface JoinRoomPayload {
    roomId: string;
}

export interface SendChatPayload {
    content: string;
}

export interface AuthenticatePayload {
    token: string;
}

export interface ReorderQueuePayload {
    targetUserId: string;
    toPosition: number;
}

export interface VotePayload {
    type: "woot" | "meh" | "grab";
    active?: boolean;
    playlistId?: string | null;
}

export interface EnqueueTrackPayload {
    url: string;
    playlistId?: string;
}

export interface ModerationPayload {
    targetUserId: string;
    reason: string;
    durationMs?: number;
}

export interface PurchasePayload {
    storeItemId: string;
    idempotencyKey: string;
}

export interface PlaybackSyncPayload {
    trackId: string;
    source: "youtube" | "soundcloud";
    sourceId: string;
    title: string;
    artist: string;
    thumbnailUrl: string;
    durationMs: number;
    startedAtServerMs: number;
    paused: boolean;
    pauseOffsetMs: number;
    serverTimeMs: number;
    djId: string;
    djUsername: string;
}

export interface RoomStateSnapshotPayload {
    roomId: string;
    roomName?: string;
    roomSlug?: string;
    roomDescription?: string;
    ownerId?: string;
    ownerUsername?: string | null;
    users: Array<{ id: string; username: string; avatar: string | null; role: string; platformRole?: string | null }>;
    queue: string[];
    queueLocked?: boolean;
    playback: PlaybackSyncPayload | null;
    votes: {
        woots: number;
        mehs: number;
        grabs: number;
        wootUserIds: string[];
    };
    clientVote?: "woot" | "meh" | null;
    clientGrabbed?: boolean;
    clientGrabPlaylistId?: string | null;
}

export interface UserPresencePayload {
    userId: string;
    username: string;
    avatar: string | null;
    role: string;
    platformRole?: string | null;
}

export interface VotesSnapshotPayload {
    woots: number;
    mehs: number;
    grabs: number;
    wootUserIds: string[];
}

function buildMessage(
    type: WsMessage["type"],
    event: string,
    payload: Record<string, unknown>,
    requestId?: string
): string {
    const msg: WsMessage = {
        type,
        event,
        version: "v1",
        timestamp: new Date().toISOString(),
        payload,
        ...(requestId && { requestId }),
    };
    return JSON.stringify(msg);
}

export function createAck(event: string, requestId: string, payload: Record<string, unknown> = {}): string {
    return buildMessage("ack", event, payload, requestId);
}

export function createError(message: string, requestId?: string): string {
    return buildMessage("error", "error", { message }, requestId);
}

export function createEvent(event: ServerEvent, payload: Record<string, unknown>): string {
    return buildMessage("event", event, payload);
}

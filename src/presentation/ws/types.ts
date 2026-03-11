import type { ServerWebSocket } from "bun";
import { PlaybackState } from "../../domain/entities/PlaybackState";
import type { PlatformRoleName } from "../../domain/entities/PlatformRole";
import { RoomQueue } from "../../domain/entities/RoomQueue";
import type { RoomRoleName } from "../../domain/entities/RoomRole";
import { Track } from "../../domain/entities/Track";
import { VoteSnapshot } from "../../domain/services/VoteSnapshot";

export type WSData = {
    sessionId?: string;
    userId?: string;
    username?: string;
    roomId?: string;
    authenticated?: boolean;
};

export type BunWS = ServerWebSocket<WSData>;
export type AuthenticatedWSData = WSData & {
    sessionId: string;
    userId: string;
    username: string;
    authenticated: true;
};
export type AuthenticatedBunWS = ServerWebSocket<AuthenticatedWSData>;

export type RoomPresenceEntry = {
    username: string;
    avatar: string | null;
    role: RoomRoleName;
    platformRole: PlatformRoleName;
    connections: number;
};

export type PresenceReleaseResult =
    | "missing"
    | "decremented"
    | "deferred"
    | "removed";

export type RoomRuntime = {
    queue: RoomQueue;
    playback: PlaybackState;
    votes: VoteSnapshot;
};

export type PlaylistHead = {
    playlistId: string;
    track: Track;
    trackIds: string[];
};

export type PublicRoomState = {
    activeUsersCount: number;
    activeUsers: Array<{ id: string; username: string; avatar: string | null }>;
    currentPlayback: {
        title: string;
        artist: string;
        thumbnailUrl: string | null;
    } | null;
};

export type UserPresenceProfile = {
    username: string;
    avatar: string | null;
    role: RoomRoleName;
    platformRole: PlatformRoleName;
};

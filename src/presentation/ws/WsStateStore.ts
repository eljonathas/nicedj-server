import { PlaybackState } from "../../domain/entities/PlaybackState";
import { RoomQueue } from "../../domain/entities/RoomQueue";
import { VoteSnapshot } from "../../domain/services/VoteSnapshot";
import type {
    AuthenticatedBunWS,
    PlaylistHead,
    PresenceReleaseResult,
    PublicRoomState,
    RoomPresenceEntry,
    RoomRuntime,
    UserPresenceProfile,
} from "./types";

export class WsStateStore {
    private readonly activeSockets = new Set<AuthenticatedBunWS>();
    private readonly userSockets = new Map<string, Set<AuthenticatedBunWS>>();
    private readonly roomMembers = new Map<string, Map<string, RoomPresenceEntry>>();
    private readonly roomRuntime = new Map<string, RoomRuntime>();
    private readonly pendingDisconnects = new Map<string, ReturnType<typeof setTimeout>>();

    registerSocket(ws: AuthenticatedBunWS) {
        this.activeSockets.add(ws);

        const existing =
            this.userSockets.get(ws.data.userId) ??
            new Set<AuthenticatedBunWS>();
        existing.add(ws);
        this.userSockets.set(ws.data.userId, existing);
    }

    unregisterSocket(ws: AuthenticatedBunWS) {
        this.activeSockets.delete(ws);

        const existing = this.userSockets.get(ws.data.userId);
        if (!existing) {
            return;
        }

        existing.delete(ws);
        if (existing.size === 0) {
            this.userSockets.delete(ws.data.userId);
        }
    }

    getSockets() {
        return this.activeSockets;
    }

    getUserSocket(userId: string) {
        const sockets = this.userSockets.get(userId);
        if (!sockets) {
            return null;
        }

        return sockets.values().next().value ?? null;
    }

    getRoomRuntime(roomId: string): RoomRuntime {
        const existing = this.roomRuntime.get(roomId);
        if (existing) {
            return existing;
        }

        const runtime: RoomRuntime = {
            queue: new RoomQueue(50),
            playback: new PlaybackState(),
            votes: new VoteSnapshot(),
        };
        this.roomRuntime.set(roomId, runtime);
        return runtime;
    }

    getRoomRuntimeEntries() {
        return this.roomRuntime.entries();
    }

    getRoomMembers(roomId: string) {
        return this.roomMembers.get(roomId);
    }

    getRoomMember(roomId: string, userId: string) {
        return this.roomMembers.get(roomId)?.get(userId) ?? null;
    }

    getDeferredRoomIdsForUser(userId: string) {
        const deferredRoomIds: string[] = [];

        for (const [roomId, members] of this.roomMembers.entries()) {
            if (members.get(userId)?.connections === 0) {
                deferredRoomIds.push(roomId);
            }
        }

        return deferredRoomIds;
    }

    getPublicRoomState(roomId: string): PublicRoomState {
        const roomMap = this.roomMembers.get(roomId);
        const runtime = this.roomRuntime.get(roomId);
        const track = runtime?.playback.track ?? null;
        const activeUsers = roomMap
            ? Array.from(roomMap.entries()).map(([id, member]) => ({
                  id,
                  username: member.username,
                  avatar: member.avatar,
              }))
            : [];

        return {
            activeUsersCount: activeUsers.length,
            activeUsers,
            currentPlayback: track
                ? {
                      title: track.title,
                      artist: track.artist,
                      thumbnailUrl: track.thumbnailUrl || null,
                  }
                : null,
        };
    }

    addPresence(roomId: string, userId: string, profile: UserPresenceProfile) {
        const roomMap = this.roomMembers.get(roomId) ?? new Map<string, RoomPresenceEntry>();
        const existing = roomMap.get(userId);

        if (existing) {
            roomMap.set(userId, {
                username: profile.username,
                avatar: profile.avatar,
                role: profile.role,
                platformRole: profile.platformRole,
                connections: existing.connections + 1,
            });
            this.roomMembers.set(roomId, roomMap);
            return false;
        }

        roomMap.set(userId, {
            username: profile.username,
            avatar: profile.avatar,
            role: profile.role,
            platformRole: profile.platformRole,
            connections: 1,
        });
        this.roomMembers.set(roomId, roomMap);
        return true;
    }

    updatePresence(roomId: string, userId: string, profile: UserPresenceProfile) {
        const roomMap = this.roomMembers.get(roomId);
        const existing = roomMap?.get(userId);
        if (!roomMap || !existing) {
            return false;
        }

        roomMap.set(userId, {
            ...existing,
            username: profile.username,
            avatar: profile.avatar,
            role: profile.role,
            platformRole: profile.platformRole,
        });

        return true;
    }

    releasePresence(
        roomId: string,
        userId: string,
        options: { defer?: boolean } = {},
    ): PresenceReleaseResult {
        const roomMap = this.roomMembers.get(roomId);
        if (!roomMap) {
            return "missing";
        }

        const existing = roomMap.get(userId);
        if (!existing) {
            return "missing";
        }

        if (existing.connections > 1) {
            roomMap.set(userId, {
                ...existing,
                connections: existing.connections - 1,
            });
            return "decremented";
        }

        if (options.defer) {
            roomMap.set(userId, {
                ...existing,
                connections: 0,
            });
            return "deferred";
        }

        roomMap.delete(userId);
        if (roomMap.size === 0) {
            this.roomMembers.delete(roomId);
        }

        return "removed";
    }

    removeDeferredPresence(roomId: string, userId: string) {
        const roomMap = this.roomMembers.get(roomId);
        if (!roomMap) {
            return false;
        }

        const existing = roomMap.get(userId);
        if (!existing || existing.connections > 0) {
            return false;
        }

        roomMap.delete(userId);
        if (roomMap.size === 0) {
            this.roomMembers.delete(roomId);
        }

        return true;
    }

    forceRemovePresence(roomId: string, userId: string) {
        const roomMap = this.roomMembers.get(roomId);
        if (!roomMap?.has(userId)) {
            return false;
        }

        roomMap.delete(userId);
        if (roomMap.size === 0) {
            this.roomMembers.delete(roomId);
        }

        return true;
    }

    cancelPendingDisconnect(roomId: string, userId: string) {
        const key = this.getPendingDisconnectKey(roomId, userId);
        const timeoutId = this.pendingDisconnects.get(key);
        if (!timeoutId) {
            return;
        }

        clearTimeout(timeoutId);
        this.pendingDisconnects.delete(key);
    }

    schedulePendingDisconnect(
        roomId: string,
        userId: string,
        delayMs: number,
        callback: () => void | Promise<void>,
    ) {
        this.cancelPendingDisconnect(roomId, userId);

        const key = this.getPendingDisconnectKey(roomId, userId);
        const timeoutId = setTimeout(() => {
            this.pendingDisconnects.delete(key);
            void callback();
        }, delayMs);

        this.pendingDisconnects.set(key, timeoutId);
    }

    private getPendingDisconnectKey(roomId: string, userId: string) {
        return `${roomId}:${userId}`;
    }
}

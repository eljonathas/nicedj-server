import type { ServerWebSocket } from "bun";
import { and, asc, eq, gt, isNull, or } from "drizzle-orm";
import {
    getDjPlaybackXpOptions,
    getVoteXpOptions,
    isDjPlaybackEligibleForXp,
} from "../../application/services/ProgressionPolicy";
import { ProgressionService, type ProgressionUpdate } from "../../application/services/ProgressionService";
import { SendChatMessageUseCase } from "../../application/use-cases/chat/SendChatMessageUseCase";
import { PlaybackState } from "../../domain/entities/PlaybackState";
import { normalizePlatformRoleName, type PlatformRoleName } from "../../domain/entities/PlatformRole";
import { RoomQueue } from "../../domain/entities/RoomQueue";
import { normalizeRoomRoleName, RoomRole, type Permission, type RoomRoleName } from "../../domain/entities/RoomRole";
import { Track } from "../../domain/entities/Track";
import { Vote, type VoteType } from "../../domain/entities/Vote";
import { VoteSnapshot } from "../../domain/services/VoteSnapshot";
import { JwtService } from "../../infra/auth/JwtService";
import { db } from "../../infra/db";
import { MediaResolverService } from "../../infra/media/MediaResolverService";
import { DrizzleUserRepository } from "../../infra/repositories/DrizzleUserRepository";
import { resolveUserAvatar } from "../shared/avatarPresenter";
import {
    auditLogsTable,
    bansTable,
    chatMessagesTable,
    mutesTable,
    playlistTracksTable,
    playlistsTable,
    roomRolesTable,
    roomsTable,
    tracksTable,
    usersTable,
} from "../../infra/db/schema";
import {
    createAck,
    createError,
    createEvent,
    type ClientCommand,
    type WsMessage,
} from "./protocol";

export type WSData = {
    userId: string;
    username: string;
    roomId?: string;
};

type BunWS = ServerWebSocket<WSData>;

type RoomPresenceEntry = {
    username: string;
    avatar: string | null;
    role: RoomRoleName;
    platformRole: PlatformRoleName;
    connections: number;
};

type PresenceReleaseResult = "missing" | "decremented" | "deferred" | "removed";

type RoomRuntime = {
    queue: RoomQueue;
    playback: PlaybackState;
    votes: VoteSnapshot;
};

type PlaylistHead = {
    playlistId: string;
    track: Track;
    trackIds: string[];
};

type PublicRoomState = {
    activeUsersCount: number;
    activeUsers: Array<{ id: string; username: string; avatar: string | null }>;
    currentPlayback: {
        title: string;
        artist: string;
        thumbnailUrl: string | null;
    } | null;
};

type RoomAccessContext = {
    ownerId: string;
    queueLocked: boolean;
    role: RoomRoleName;
    roomRole: RoomRole;
};

export class WsGateway {
    private activeSockets: Set<BunWS> = new Set();
    private connections: Map<string, BunWS> = new Map();
    private roomMembers: Map<string, Map<string, RoomPresenceEntry>> = new Map();
    private roomRuntime: Map<string, RoomRuntime> = new Map();
    private pendingDisconnects: Map<string, ReturnType<typeof setTimeout>> = new Map();
    private disconnectGraceMs: number;
    private jwtService: JwtService;
    private mediaResolver = new MediaResolverService();
    private progressionService = new ProgressionService(new DrizzleUserRepository());

    constructor(
        private sendChatMessageUseCase: SendChatMessageUseCase,
        jwtService?: JwtService
    ) {
        this.jwtService = jwtService || new JwtService();
        this.disconnectGraceMs = this.resolveDisconnectGraceMs();
        setInterval(() => {
            void this.tickRooms();
        }, 1000);
    }

    async authenticateAndUpgrade(req: Request, server: any): Promise<boolean> {
        const url = new URL(req.url);
        const token = url.searchParams.get("token");

        if (!token) return false;

        try {
            const payload = await this.jwtService.verifyToken(token);
            const upgraded = server.upgrade(req, {
                data: {
                    userId: payload.userId,
                    username: payload.username,
                },
            });
            return upgraded;
        } catch {
            return false;
        }
    }

    onOpen(ws: BunWS) {
        this.activeSockets.add(ws);
        this.connections.set(ws.data.userId, ws);
        ws.send(createAck("connected", "", { userId: ws.data.userId, username: ws.data.username }));
    }

    onClose(ws: BunWS) {
        void this.handleSocketClose(ws);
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

    async onMessage(ws: BunWS, raw: string | Buffer) {
        const message = typeof raw === "string" ? raw : raw.toString();

        let parsed: WsMessage;
        try {
            parsed = JSON.parse(message);
        } catch {
            ws.send(createError("Invalid JSON"));
            return;
        }

        if (parsed.version !== "v1") {
            ws.send(createError("Unsupported protocol version", parsed.requestId));
            return;
        }

        const command = parsed.event as ClientCommand;
        const requestId = parsed.requestId;

        try {
            switch (command) {
                case "ping":
                    ws.send(createAck("pong", requestId || ""));
                    break;

                case "join_room":
                    await this.handleJoinRoom(ws, parsed.payload as { roomId: string }, requestId);
                    break;

                case "leave_room":
                    await this.handleLeaveRoom(ws, requestId);
                    break;

                case "send_chat":
                    await this.handleSendChat(ws, parsed.payload as { content: string }, requestId);
                    break;

                case "join_queue":
                    await this.handleJoinQueue(ws, requestId);
                    break;

                case "leave_queue":
                    await this.handleLeaveQueue(ws, requestId);
                    break;

                case "reorder_queue":
                    await this.handleReorderQueue(
                        ws,
                        parsed.payload as { targetUserId: string; toPosition: number },
                        requestId
                    );
                    break;

                case "vote":
                    await this.handleVote(ws, parsed.payload as { type: VoteType }, requestId);
                    break;

                case "mute_user":
                    await this.handleMuteUser(
                        ws,
                        parsed.payload as { targetUserId: string; reason?: string; durationMs?: number },
                        requestId
                    );
                    break;

                case "kick_user":
                    await this.handleKickUser(
                        ws,
                        parsed.payload as { targetUserId: string; reason?: string },
                        requestId
                    );
                    break;

                case "ban_user":
                    await this.handleBanUser(
                        ws,
                        parsed.payload as { targetUserId: string; reason?: string; durationMs?: number },
                        requestId
                    );
                    break;

                case "clear_chat":
                    await this.handleClearChat(ws, requestId);
                    break;

                default:
                    ws.send(createError(`Unknown command: ${command}`, requestId));
            }
        } catch (error: any) {
            ws.send(createError(error.message, requestId));
        }
    }

    private async handleJoinRoom(ws: BunWS, payload: { roomId: string }, requestId?: string) {
        if (!payload?.roomId || typeof payload.roomId !== "string") {
            ws.send(createError("roomId is required", requestId));
            return;
        }

        const activeBan = await this.getActiveBan(payload.roomId, ws.data.userId);
        if (activeBan) {
            ws.send(createError("You are banned from this room", requestId));
            return;
        }

        const previousRoomId = ws.data.roomId;
        const nextRoomId = payload.roomId;

        this.cancelPendingDisconnect(nextRoomId, ws.data.userId);

        if (previousRoomId && previousRoomId !== nextRoomId) {
            this.cancelPendingDisconnect(previousRoomId, ws.data.userId);
            ws.unsubscribe(`room:${previousRoomId}`);
            const removed = this.releasePresence(previousRoomId, ws.data.userId);
            ws.data.roomId = undefined;

            if (removed === "removed") {
                const queueChanged = await this.removeUserFromQueue(previousRoomId, ws.data.userId);
                if (queueChanged) {
                    await this.publishRoomSnapshot(previousRoomId);
                }

                this.publishToRoom(
                    previousRoomId,
                    createEvent("user_left", {
                        userId: ws.data.userId,
                        username: ws.data.username,
                    })
                );
            }
        }

        if (previousRoomId !== nextRoomId) {
            ws.subscribe(`room:${nextRoomId}`);
            ws.data.roomId = nextRoomId;
        }

        const joiningSameRoom = previousRoomId === nextRoomId;
        let joinedPresence = false;

        if (!joiningSameRoom) {
            const profile = await this.getUserPresenceProfile(ws.data.userId, nextRoomId);
            joinedPresence = this.addPresence(nextRoomId, ws.data.userId, profile);
        }

        ws.send(createAck("join_room", requestId || "", { roomId: nextRoomId }));
        ws.send(createEvent("room_state_snapshot", await this.buildRoomSnapshot(nextRoomId)));

        if (joinedPresence) {
            const member = this.roomMembers.get(nextRoomId)?.get(ws.data.userId);
            this.publishToRoom(
                nextRoomId,
                createEvent("user_joined", {
                    userId: ws.data.userId,
                    username: member?.username ?? ws.data.username,
                    avatar: member?.avatar ?? null,
                    role: member?.role ?? "user",
                    platformRole: member?.platformRole ?? "none",
                })
            );
        }
    }

    private async handleLeaveRoom(ws: BunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createAck("leave_room", requestId || "", { roomId: null }));
            return;
        }

        const roomId = ws.data.roomId;
        this.cancelPendingDisconnect(roomId, ws.data.userId);
        ws.unsubscribe(`room:${roomId}`);
        ws.data.roomId = undefined;

        const removed = this.releasePresence(roomId, ws.data.userId);

        if (removed === "removed") {
            const queueChanged = await this.removeUserFromQueue(roomId, ws.data.userId);
            if (queueChanged) {
                await this.publishRoomSnapshot(roomId);
            }

            this.publishToRoom(
                roomId,
                createEvent("user_left", { userId: ws.data.userId, username: ws.data.username })
            );
        }

        ws.send(createAck("leave_room", requestId || "", { roomId }));
    }

    private async handleSendChat(ws: BunWS, payload: { content: string }, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const access = await this.requireRoomPermission(ws.data.userId, ws.data.roomId, "send_chat");
        if (!access.roomRole.hasPermission("send_chat")) {
            ws.send(createError("You cannot chat in this room", requestId));
            return;
        }

        const activeMute = await this.getActiveMute(ws.data.roomId, ws.data.userId);
        if (activeMute) {
            ws.send(createError("You are muted in this room", requestId));
            return;
        }

        const result = await this.sendChatMessageUseCase.execute({
            roomId: ws.data.roomId,
            userId: ws.data.userId,
            content: payload.content,
            skipMembershipCheck: true,
        });

        const member =
            this.roomMembers.get(ws.data.roomId)?.get(ws.data.userId) ??
            await this.getUserPresenceProfile(ws.data.userId, ws.data.roomId);

        const chatEvent = createEvent("message_created", {
            id: result.id,
            roomId: result.roomId,
            userId: result.userId,
            username: member.username,
            avatar: member.avatar,
            role: member.role,
            platformRole: member.platformRole,
            content: result.content,
            timestamp: result.timestamp.toISOString(),
        });

        this.publishToRoom(ws.data.roomId, chatEvent);
    }

    private async handleJoinQueue(ws: BunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const roomId = ws.data.roomId;
        const access = await this.requireRoomPermission(ws.data.userId, roomId, "join_queue");
        const runtime = this.getRoomRuntime(roomId);

        if (access.queueLocked && !access.roomRole.hasPermission("bypass_queue_lock")) {
            ws.send(createError("The DJ queue is locked for regular users", requestId));
            return;
        }

        const playlist = await this.getPlayablePlaylistHead(ws.data.userId);
        if (!playlist) {
            ws.send(createError("No playable playlist with tracks was found for this user", requestId));
            return;
        }

        runtime.queue.join(ws.data.userId);

        if (!runtime.playback.track) {
            await this.startPlaybackForCurrentDj(roomId);
        }

        await this.publishRoomSnapshot(roomId);
        ws.send(createAck("join_queue", requestId || "", { queue: runtime.queue.queue }));
    }

    private async handleLeaveQueue(ws: BunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const roomId = ws.data.roomId;
        const changed = await this.removeUserFromQueue(roomId, ws.data.userId);

        if (changed) {
            await this.publishRoomSnapshot(roomId);
        }

        ws.send(createAck("leave_queue", requestId || "", { roomId }));
    }

    private async handleReorderQueue(
        ws: BunWS,
        payload: { targetUserId: string; toPosition: number },
        requestId?: string
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        await this.requireRoomPermission(ws.data.userId, ws.data.roomId, "manage_queue");

        if (!payload?.targetUserId || typeof payload.targetUserId !== "string") {
            ws.send(createError("targetUserId is required", requestId));
            return;
        }

        if (!Number.isInteger(payload.toPosition)) {
            ws.send(createError("toPosition must be an integer", requestId));
            return;
        }

        const runtime = this.getRoomRuntime(ws.data.roomId);
        const queue = runtime.queue.queue;
        const currentDjId = runtime.playback.djId;
        const isCurrentDjPinned = Boolean(runtime.playback.track && currentDjId && queue[0] === currentDjId);
        const currentIndex = queue.indexOf(payload.targetUserId);

        if (currentIndex === -1) {
            ws.send(createError("Target user is not in the DJ queue", requestId));
            return;
        }

        if (isCurrentDjPinned && payload.targetUserId === currentDjId) {
            ws.send(createError("The current DJ cannot be moved while playing", requestId));
            return;
        }

        const minIndex = isCurrentDjPinned ? 1 : 0;
        const maxIndex = queue.length - 1;
        const nextIndex = Math.max(minIndex, Math.min(payload.toPosition, maxIndex));

        if (currentIndex === nextIndex) {
            ws.send(createAck("reorder_queue", requestId || "", { queue }));
            return;
        }

        runtime.queue.moveUser(payload.targetUserId, nextIndex);

        const actor = this.roomMembers.get(ws.data.roomId)?.get(ws.data.userId)
            ?? await this.getUserPresenceProfile(ws.data.userId, ws.data.roomId);
        const target = this.roomMembers.get(ws.data.roomId)?.get(payload.targetUserId)
            ?? await this.getUserPresenceProfile(payload.targetUserId, ws.data.roomId);

        await this.writeAuditLog(ws.data.roomId, ws.data.userId, "queue_reordered", payload.targetUserId, {
            fromPosition: currentIndex,
            toPosition: nextIndex,
        });

        this.publishToRoom(
            ws.data.roomId,
            createEvent("queue_reordered", {
                queue: runtime.queue.queue,
                actorUserId: ws.data.userId,
                targetUserId: payload.targetUserId,
                fromPosition: currentIndex,
                toPosition: nextIndex,
            })
        );

        this.publishSystemMessage(
            ws.data.roomId,
            `${actor.username} moveu ${target.username} para a posição ${nextIndex + 1} da fila.`
        );

        ws.send(createAck("reorder_queue", requestId || "", { queue: runtime.queue.queue }));
    }

    private async handleMuteUser(
        ws: BunWS,
        payload: { targetUserId: string; reason?: string; durationMs?: number },
        requestId?: string
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const target = await this.requireModerationTarget(ws.data.userId, ws.data.roomId, payload.targetUserId, "mute_user");
        const muteDurationMs = Math.max(60_000, payload.durationMs ?? 15 * 60_000);
        const expiresAt = new Date(Date.now() + muteDurationMs);

        await db.insert(mutesTable).values({
            id: crypto.randomUUID(),
            roomId: ws.data.roomId,
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason: payload.reason?.trim() || "Muted by room staff",
            expiresAt,
            createdAt: new Date(),
        });

        await this.writeAuditLog(ws.data.roomId, ws.data.userId, "mute_user", payload.targetUserId, {
            targetRole: target.role,
            reason: payload.reason?.trim() || null,
            durationMs: muteDurationMs,
        });

        const event = createEvent("user_muted", {
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason: payload.reason?.trim() || null,
            expiresAt: expiresAt.toISOString(),
        });

        this.publishToRoom(ws.data.roomId, event);
        ws.send(createAck("mute_user", requestId || "", { userId: payload.targetUserId, expiresAt: expiresAt.toISOString() }));
    }

    private async handleKickUser(
        ws: BunWS,
        payload: { targetUserId: string; reason?: string },
        requestId?: string
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const target = await this.requireModerationTarget(ws.data.userId, ws.data.roomId, payload.targetUserId, "kick_user");

        await this.writeAuditLog(ws.data.roomId, ws.data.userId, "kick_user", payload.targetUserId, {
            targetRole: target.role,
            reason: payload.reason?.trim() || null,
        });

        await this.ejectUserFromRoom(ws.data.roomId, payload.targetUserId, "user_kicked", {
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason: payload.reason?.trim() || null,
        });

        ws.send(createAck("kick_user", requestId || "", { userId: payload.targetUserId }));
    }

    private async handleBanUser(
        ws: BunWS,
        payload: { targetUserId: string; reason?: string; durationMs?: number },
        requestId?: string
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const target = await this.requireModerationTarget(ws.data.userId, ws.data.roomId, payload.targetUserId, "ban_user");
        const expiresAt =
            typeof payload.durationMs === "number" && payload.durationMs > 0
                ? new Date(Date.now() + Math.max(payload.durationMs, 60_000))
                : null;

        await db.insert(bansTable).values({
            id: crypto.randomUUID(),
            roomId: ws.data.roomId,
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason: payload.reason?.trim() || "Banned by room staff",
            expiresAt,
            createdAt: new Date(),
        });

        await this.writeAuditLog(ws.data.roomId, ws.data.userId, "ban_user", payload.targetUserId, {
            targetRole: target.role,
            reason: payload.reason?.trim() || null,
            durationMs: payload.durationMs ?? null,
        });

        await this.ejectUserFromRoom(ws.data.roomId, payload.targetUserId, "user_banned", {
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason: payload.reason?.trim() || null,
            expiresAt: expiresAt?.toISOString() ?? null,
        });

        ws.send(createAck("ban_user", requestId || "", {
            userId: payload.targetUserId,
            expiresAt: expiresAt?.toISOString() ?? null,
        }));
    }

    private async handleClearChat(ws: BunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        await this.requireRoomPermission(ws.data.userId, ws.data.roomId, "clear_chat");

        await db.delete(chatMessagesTable).where(eq(chatMessagesTable.roomId, ws.data.roomId));
        await this.writeAuditLog(ws.data.roomId, ws.data.userId, "clear_chat", null, {});
        this.publishToRoom(ws.data.roomId, createEvent("chat_cleared", {
            moderatorId: ws.data.userId,
        }));

        ws.send(createAck("clear_chat", requestId || "", { roomId: ws.data.roomId }));
    }

    private async handleVote(ws: BunWS, payload: { type: VoteType }, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        if (!payload || !["woot", "meh", "grab"].includes(payload.type)) {
            ws.send(createError("Vote type is invalid", requestId));
            return;
        }

        const runtime = this.getRoomRuntime(ws.data.roomId);
        const track = runtime.playback.track;
        const previousVote = runtime.votes.getUserVote(ws.data.userId)?.type;

        if (!track) {
            ws.send(createError("No track is playing", requestId));
            return;
        }

        runtime.votes.addVote(
            Vote.create({
                userId: ws.data.userId,
                roomId: ws.data.roomId,
                trackId: track.id,
                type: payload.type,
            })
        );

        this.publishToRoom(
            ws.data.roomId,
            createEvent("vote_updated", {
                userId: ws.data.userId,
                type: payload.type,
            })
        );
        this.publishToRoom(ws.data.roomId, createEvent("votes_snapshot", runtime.votes.toJSON()));

        if (payload.type !== previousVote) {
            let progression: ProgressionUpdate | null = null;

            if (payload.type === "woot") {
                progression = await this.progressionService.awardXp(
                    ws.data.userId,
                    "vote_woot",
                    getVoteXpOptions({
                        source: track.source,
                        sourceId: track.sourceId,
                        durationMs: track.durationMs,
                    }, "woot")
                );
            }

            if (payload.type === "grab") {
                progression = await this.progressionService.awardXp(
                    ws.data.userId,
                    "vote_grab",
                    getVoteXpOptions({
                        source: track.source,
                        sourceId: track.sourceId,
                        durationMs: track.durationMs,
                    }, "grab")
                );
            }

            this.publishProgressionUpdate(progression);
        }

        ws.send(createAck("vote", requestId || "", { type: payload.type }));
    }

    private async handleSocketClose(ws: BunWS) {
        this.activeSockets.delete(ws);

        const current = this.connections.get(ws.data.userId);
        if (current === ws) {
            this.connections.delete(ws.data.userId);
        }

        if (!ws.data.roomId) {
            return;
        }

        const roomId = ws.data.roomId;
        ws.unsubscribe(`room:${roomId}`);
        const released = this.releasePresence(roomId, ws.data.userId, { defer: true });

        if (released !== "deferred") {
            return;
        }

        this.schedulePendingDisconnect(roomId, ws.data.userId, ws.data.username);
    }

    private getRoomRuntime(roomId: string): RoomRuntime {
        const existing = this.roomRuntime.get(roomId);
        if (existing) return existing;

        const runtime: RoomRuntime = {
            queue: new RoomQueue(50),
            playback: new PlaybackState(),
            votes: new VoteSnapshot(),
        };
        this.roomRuntime.set(roomId, runtime);
        return runtime;
    }

    private async tickRooms() {
        for (const [roomId, runtime] of this.roomRuntime.entries()) {
            if (!runtime.playback.track) continue;

            const now = Date.now();

            if (runtime.playback.hasEnded(now)) {
                await this.rewardCompletedDjPlayback(runtime, now);
                await this.advancePlayback(roomId);
                await this.publishRoomSnapshot(roomId);
            }
        }
    }

    private async removeUserFromQueue(roomId: string, userId: string): Promise<boolean> {
        const runtime = this.getRoomRuntime(roomId);
        const wasQueued = runtime.queue.queue.includes(userId);
        const wasCurrentDj = runtime.playback.djId === userId;

        if (!wasQueued && !wasCurrentDj) {
            return false;
        }

        runtime.queue.leave(userId);

        if (wasCurrentDj) {
            runtime.playback.stop();
            runtime.votes.reset();
            await this.startPlaybackForCurrentDj(roomId);
        }

        return true;
    }

    private async advancePlayback(roomId: string) {
        const runtime = this.getRoomRuntime(roomId);
        const currentDjId = runtime.playback.djId;

        if (currentDjId && runtime.queue.queue.includes(currentDjId)) {
            runtime.queue.leave(currentDjId);
            runtime.queue.join(currentDjId);
        }

        runtime.playback.stop();
        runtime.votes.reset();
        await this.startPlaybackForCurrentDj(roomId);
    }

    private async startPlaybackForCurrentDj(roomId: string) {
        const runtime = this.getRoomRuntime(roomId);

        while (runtime.queue.length > 0) {
            const djId = runtime.queue.peekCurrentDj();
            if (!djId) break;

            const playlist = await this.getPlayablePlaylistHead(djId);
            if (!playlist) {
                runtime.queue.leave(djId);
                continue;
            }

            runtime.playback.play(playlist.track, djId, Date.now());
            runtime.votes.reset();
            await this.rotatePlaylistTrack(playlist.playlistId, playlist.trackIds);
            return;
        }

        runtime.playback.stop();
        runtime.votes.reset();
    }

    private async getPlayablePlaylistHead(userId: string): Promise<PlaylistHead | null> {
        const playlists = await db
            .select({
                id: playlistsTable.id,
                isActive: playlistsTable.isActive,
            })
            .from(playlistsTable)
            .where(eq(playlistsTable.userId, userId));

        const prioritizedPlaylists = [...playlists].sort((left, right) => Number(right.isActive) - Number(left.isActive));

        for (const playlist of prioritizedPlaylists) {
            const tracks = await db
                .select({
                    id: tracksTable.id,
                    sourceId: tracksTable.sourceId,
                    source: tracksTable.source,
                    title: tracksTable.title,
                    artist: tracksTable.artist,
                    durationMs: tracksTable.durationMs,
                    thumbnailUrl: tracksTable.thumbnailUrl,
                })
                .from(playlistTracksTable)
                .innerJoin(tracksTable, eq(playlistTracksTable.trackId, tracksTable.id))
                .where(eq(playlistTracksTable.playlistId, playlist.id))
                .orderBy(asc(playlistTracksTable.position));

            const hydratedTracks = await this.refreshLegacyYouTubeMetadata(tracks);

            if (hydratedTracks.length === 0) {
                continue;
            }

            if (!playlist.isActive) {
                await this.promotePlaylistToActive(userId, playlist.id);
            }

            const track = hydratedTracks[0]!;

            return {
                playlistId: playlist.id,
                trackIds: hydratedTracks.map((item) => item.id),
                track: new Track({
                    id: track.id,
                    sourceId: track.sourceId,
                    source: track.source as "youtube" | "soundcloud",
                    title: track.title,
                    artist: track.artist,
                    durationMs: track.durationMs,
                    thumbnailUrl: track.thumbnailUrl ?? "",
                }),
            };
        }

        return null;
    }

    private async getRoomAccessContext(userId: string, roomId: string): Promise<RoomAccessContext> {
        const room = await this.getRoomRecord(roomId);
        const roles = await db
            .select({ role: roomRolesTable.role })
            .from(roomRolesTable)
            .where(and(eq(roomRolesTable.userId, userId), eq(roomRolesTable.roomId, roomId)));

        const role = normalizeRoomRoleName(roles[0]?.role, {
            fallback: "user",
            isRoomOwner: room.ownerId === userId,
        });

        return {
            ownerId: room.ownerId,
            queueLocked: room.queueLocked,
            role,
            roomRole: new RoomRole(userId, roomId, role),
        };
    }

    private async getRoomRecord(roomId: string) {
        const rooms = await db
            .select({
                ownerId: roomsTable.ownerId,
                queueLocked: roomsTable.queueLocked,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId));

        const room = rooms[0];
        if (!room) {
            throw new Error("Room not found");
        }

        return room;
    }

    private async requireRoomPermission(userId: string, roomId: string, permission: Permission) {
        const access = await this.getRoomAccessContext(userId, roomId);
        if (!access.roomRole.hasPermission(permission)) {
            throw new Error(this.getPermissionErrorMessage(permission));
        }

        return access;
    }

    private getPermissionErrorMessage(permission: Permission) {
        switch (permission) {
            case "send_chat":
                return "You cannot chat in this room";
            case "join_queue":
                return "You cannot join the DJ queue in this room";
            case "mute_user":
                return "You cannot mute users in this room";
            case "kick_user":
                return "You cannot kick users in this room";
            case "ban_user":
                return "You cannot ban users in this room";
            case "clear_chat":
                return "You cannot clear the room chat";
            default:
                return "You do not have permission for this action";
        }
    }

    private async requireModerationTarget(
        actorUserId: string,
        roomId: string,
        targetUserId: string | undefined,
        permission: "mute_user" | "kick_user" | "ban_user"
    ) {
        if (!targetUserId || typeof targetUserId !== "string") {
            throw new Error("targetUserId is required");
        }

        if (actorUserId === targetUserId) {
            throw new Error("You cannot moderate yourself");
        }

        if (!this.roomMembers.get(roomId)?.has(targetUserId)) {
            throw new Error("Target user is not currently in the room");
        }

        const actorAccess = await this.requireRoomPermission(actorUserId, roomId, permission);
        const targetProfile = await this.getUserPresenceProfile(targetUserId, roomId);

        if (!RoomRole.canManage(actorAccess.role, targetProfile.role)) {
            throw new Error("You cannot moderate a user with the same or higher role");
        }

        return targetProfile;
    }

    private async getActiveMute(roomId: string, userId: string) {
        const now = new Date();
        const records = await db
            .select({
                id: mutesTable.id,
                expiresAt: mutesTable.expiresAt,
            })
            .from(mutesTable)
            .where(
                and(
                    eq(mutesTable.roomId, roomId),
                    eq(mutesTable.userId, userId),
                    gt(mutesTable.expiresAt, now)
                )
            );

        return records[0] ?? null;
    }

    private async getActiveBan(roomId: string, userId: string) {
        const now = new Date();
        const records = await db
            .select({
                id: bansTable.id,
                expiresAt: bansTable.expiresAt,
            })
            .from(bansTable)
            .where(
                and(
                    eq(bansTable.roomId, roomId),
                    eq(bansTable.userId, userId),
                    or(isNull(bansTable.expiresAt), gt(bansTable.expiresAt, now))
                )
            );

        return records[0] ?? null;
    }

    private async writeAuditLog(
        roomId: string,
        actorId: string,
        action: string,
        targetId: string | null,
        details: Record<string, unknown>
    ) {
        await db.insert(auditLogsTable).values({
            id: crypto.randomUUID(),
            roomId,
            actorId,
            action,
            targetId,
            details,
            createdAt: new Date(),
        });
    }

    private async ejectUserFromRoom(
        roomId: string,
        userId: string,
        eventName: "user_kicked" | "user_banned",
        payload: Record<string, unknown>
    ) {
        this.cancelPendingDisconnect(roomId, userId);
        const username = this.roomMembers.get(roomId)?.get(userId)?.username ?? userId;

        let hadRoomSocket = false;
        for (const socket of this.activeSockets) {
            if (socket.data.userId !== userId || socket.data.roomId !== roomId) {
                continue;
            }

            hadRoomSocket = true;
            socket.unsubscribe(`room:${roomId}`);
            socket.data.roomId = undefined;
            socket.send(createEvent(eventName, payload));
        }

        const removedPresence = this.forceRemovePresence(roomId, userId);
        const queueChanged = await this.removeUserFromQueue(roomId, userId);

        if (removedPresence || hadRoomSocket) {
            this.publishToRoom(
                roomId,
                createEvent("user_left", {
                    userId,
                    username,
                })
            );
        }

        if (removedPresence || queueChanged) {
            await this.publishRoomSnapshot(roomId);
        }
    }

    private async promotePlaylistToActive(userId: string, playlistId: string) {
        await db.update(playlistsTable).set({ isActive: false }).where(eq(playlistsTable.userId, userId));
        await db.update(playlistsTable).set({ isActive: true }).where(eq(playlistsTable.id, playlistId));
    }

    private async refreshLegacyYouTubeMetadata<
        T extends {
            id: string;
            sourceId: string;
            source: string;
            title: string;
            artist: string;
            durationMs: number;
            thumbnailUrl: string | null;
        },
    >(tracks: T[]): Promise<T[]> {
        const nextTracks: T[] = [];

        for (const track of tracks) {
            if (!this.isLegacyMockTrack(track)) {
                nextTracks.push(track);
                continue;
            }

            const refreshedTrack = await this.mediaResolver.resolveYouTubeId(track.sourceId);

            await db
                .update(tracksTable)
                .set({
                    title: refreshedTrack.title,
                    artist: refreshedTrack.artist,
                    durationMs: refreshedTrack.durationMs,
                    thumbnailUrl: refreshedTrack.thumbnailUrl,
                })
                .where(eq(tracksTable.id, track.id));

            nextTracks.push({
                ...track,
                title: refreshedTrack.title,
                artist: refreshedTrack.artist,
                durationMs: refreshedTrack.durationMs,
                thumbnailUrl: refreshedTrack.thumbnailUrl,
            });
        }

        return nextTracks;
    }

    private isLegacyMockTrack(track: { source: string; title: string; artist: string }) {
        return (
            track.source === "youtube" &&
            (track.title.includes("Mocked API") || track.artist.includes("Mocked"))
        );
    }

    private async rotatePlaylistTrack(playlistId: string, trackIds: string[]) {
        if (trackIds.length <= 1) return;

        const firstTrackId = trackIds[0];
        if (!firstTrackId) return;

        const nextOrder = [...trackIds.slice(1), firstTrackId];
        const entries = await db
            .select({
                id: playlistTracksTable.id,
                trackId: playlistTracksTable.trackId,
            })
            .from(playlistTracksTable)
            .where(eq(playlistTracksTable.playlistId, playlistId))
            .orderBy(asc(playlistTracksTable.position));

        const entryIdsByTrackId = new Map(entries.map((entry) => [entry.trackId, entry.id]));

        for (const [position, trackId] of nextOrder.entries()) {
            const entryId = entryIdsByTrackId.get(trackId);
            if (!entryId) continue;

            await db
                .update(playlistTracksTable)
                .set({ position })
                .where(eq(playlistTracksTable.id, entryId));
        }
    }

    private async getUserPresenceProfile(userId: string, roomId: string) {
        const room = await this.getRoomRecord(roomId);
        const users = await db
            .select({
                username: usersTable.username,
                avatar: usersTable.avatar,
                platformRole: usersTable.platformRole,
            })
            .from(usersTable)
            .where(eq(usersTable.id, userId));

        const roles = await db
            .select({ role: roomRolesTable.role })
            .from(roomRolesTable)
            .where(and(eq(roomRolesTable.userId, userId), eq(roomRolesTable.roomId, roomId)));

        return {
            username: users[0]?.username ?? this.connections.get(userId)?.data.username ?? userId,
            avatar: await resolveUserAvatar(users[0]?.avatar),
            role: normalizeRoomRoleName(roles[0]?.role, {
                fallback: "user",
                isRoomOwner: room.ownerId === userId,
            }),
            platformRole: normalizePlatformRoleName(users[0]?.platformRole),
        };
    }

    private addPresence(
        roomId: string,
        userId: string,
        profile: { username: string; avatar: string | null; role: RoomRoleName; platformRole: PlatformRoleName }
    ): boolean {
        const roomMap = this.roomMembers.get(roomId) || new Map<string, RoomPresenceEntry>();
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

    private releasePresence(
        roomId: string,
        userId: string,
        options: { defer?: boolean } = {}
    ): PresenceReleaseResult {
        const roomMap = this.roomMembers.get(roomId);
        if (!roomMap) return "missing";

        const existing = roomMap.get(userId);
        if (!existing) return "missing";

        if (existing.connections > 1) {
            roomMap.set(userId, {
                username: existing.username,
                avatar: existing.avatar,
                role: existing.role,
                platformRole: existing.platformRole,
                connections: existing.connections - 1,
            });
            return "decremented";
        }

        if (options.defer) {
            roomMap.set(userId, {
                username: existing.username,
                avatar: existing.avatar,
                role: existing.role,
                platformRole: existing.platformRole,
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

    private removeDeferredPresence(roomId: string, userId: string): boolean {
        const roomMap = this.roomMembers.get(roomId);
        if (!roomMap) return false;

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

    private forceRemovePresence(roomId: string, userId: string) {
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

    private async buildRoomSnapshot(roomId: string): Promise<Record<string, unknown>> {
        const roomMap = this.roomMembers.get(roomId);
        const runtime = this.getRoomRuntime(roomId);
        const room = await this.getRoomRecord(roomId);
        const now = Date.now();
        const playback = runtime.playback.track
            ? await this.buildPlaybackPayload(roomId, runtime.playback, now)
            : null;

        return {
            roomId,
            users: roomMap
                ? Array.from(roomMap.entries())
                    .map(([id, member]) => ({
                        id,
                        username: member.username,
                        avatar: member.avatar,
                        role: member.role,
                        platformRole: member.platformRole,
                    }))
                    .sort((left, right) => {
                        const roleDelta = RoomRole.getRoleHierarchy().indexOf(right.role as RoomRoleName)
                            - RoomRole.getRoleHierarchy().indexOf(left.role as RoomRoleName);
                        if (roleDelta !== 0) {
                            return roleDelta;
                        }

                        return left.username.localeCompare(right.username);
                    })
                : [],
            queue: runtime.queue.queue,
            queueLocked: room.queueLocked,
            playback,
            votes: runtime.votes.toJSON(),
        };
    }

    private async buildPlaybackPayload(roomId: string, playback: PlaybackState, serverTimeMs: number) {
        const track = playback.track;
        const djId = playback.djId;

        if (!track || !djId) {
            return null;
        }

        const member = this.roomMembers.get(roomId)?.get(djId);
        let djUsername = member?.username;

        if (!djUsername) {
            const users = await db
                .select({ username: usersTable.username })
                .from(usersTable)
                .where(eq(usersTable.id, djId));
            djUsername = users[0]?.username ?? djId;
        }

        return {
            trackId: track.id,
            source: track.source,
            sourceId: track.sourceId,
            title: track.title,
            artist: track.artist,
            thumbnailUrl: track.thumbnailUrl,
            durationMs: track.durationMs,
            startedAtServerMs: playback.startedAtServerMs ?? serverTimeMs,
            paused: playback.isPaused,
            pauseOffsetMs: playback.pauseOffsetMs,
            serverTimeMs,
            djId,
            djUsername,
        };
    }

    private publishToRoom(roomId: string, message: string) {
        for (const socket of this.activeSockets) {
            if (socket.data.roomId === roomId) {
                socket.send(message);
            }
        }
    }

    private publishToUser(userId: string, message: string) {
        for (const socket of this.activeSockets) {
            if (socket.data.userId === userId) {
                socket.send(message);
            }
        }
    }

    private publishSystemMessage(roomId: string, content: string) {
        this.publishToRoom(roomId, createEvent("message_created", {
            id: `system-${crypto.randomUUID()}`,
            roomId,
            userId: "system",
            username: "Sistema",
            avatar: null,
            role: "host",
            platformRole: "none",
            content,
            timestamp: new Date().toISOString(),
            system: true,
        }));
    }

    private publishProgressionUpdate(update: ProgressionUpdate | null) {
        if (!update) {
            return;
        }

        this.publishToUser(update.userId, createEvent("xp_updated", {
            action: update.action,
            xpGained: update.xpGained,
            xp: update.xp,
            level: update.level,
        }));

        if (update.coinsGained > 0) {
            this.publishToUser(update.userId, createEvent("wallet_updated", {
                action: update.action,
                coinsGained: update.coinsGained,
                levelUpCoinsGained: update.levelUpCoinsGained,
                coins: update.coins,
                diamonds: update.diamonds,
            }));
        }

        if (update.leveledUp) {
            this.publishToUser(update.userId, createEvent("level_up", {
                action: update.action,
                xpGained: update.xpGained,
                coinsGained: update.coinsGained,
                xp: update.xp,
                level: update.level,
                previousLevel: update.previousLevel,
            }));
        }
    }

    private async rewardCompletedDjPlayback(runtime: RoomRuntime, currentServerTimeMs: number) {
        const track = runtime.playback.track;
        const djId = runtime.playback.djId;

        if (!track || !djId) {
            return;
        }

        const playedMs = runtime.playback.getCurrentPositionMs(currentServerTimeMs);
        if (!isDjPlaybackEligibleForXp({
            source: track.source,
            sourceId: track.sourceId,
            durationMs: track.durationMs,
        }, playedMs)) {
            return;
        }

        this.publishProgressionUpdate(
            await this.progressionService.awardXp(
                djId,
                "dj_track_played",
                getDjPlaybackXpOptions({
                    source: track.source,
                    sourceId: track.sourceId,
                })
            )
        );
    }

    private async publishRoomSnapshot(roomId: string) {
        this.publishToRoom(roomId, createEvent("room_state_snapshot", await this.buildRoomSnapshot(roomId)));
    }

    private resolveDisconnectGraceMs() {
        const configured = Number(process.env.WS_DISCONNECT_GRACE_MS ?? "15000");
        if (!Number.isFinite(configured)) {
            return 15000;
        }

        return Math.max(3000, configured);
    }

    private getPendingDisconnectKey(roomId: string, userId: string) {
        return `${roomId}:${userId}`;
    }

    private cancelPendingDisconnect(roomId: string, userId: string) {
        const key = this.getPendingDisconnectKey(roomId, userId);
        const timeoutId = this.pendingDisconnects.get(key);

        if (!timeoutId) {
            return;
        }

        clearTimeout(timeoutId);
        this.pendingDisconnects.delete(key);
    }

    private schedulePendingDisconnect(roomId: string, userId: string, username: string) {
        this.cancelPendingDisconnect(roomId, userId);

        const key = this.getPendingDisconnectKey(roomId, userId);
        const timeoutId = setTimeout(() => {
            void this.finalizePendingDisconnect(roomId, userId, username);
        }, this.disconnectGraceMs);

        this.pendingDisconnects.set(key, timeoutId);
    }

    private async finalizePendingDisconnect(roomId: string, userId: string, username: string) {
        this.pendingDisconnects.delete(this.getPendingDisconnectKey(roomId, userId));

        const removed = this.removeDeferredPresence(roomId, userId);
        if (!removed) {
            return;
        }

        const queueChanged = await this.removeUserFromQueue(roomId, userId);
        if (queueChanged) {
            await this.publishRoomSnapshot(roomId);
        }

        this.publishToRoom(roomId, createEvent("user_left", { userId, username }));
    }
}

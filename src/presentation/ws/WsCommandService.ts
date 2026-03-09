import {
    getDjPlaybackXpOptions,
    getVoteXpOptions,
    isDjPlaybackEligibleForXp,
} from "../../application/services/ProgressionPolicy";
import type {
    ProgressionService,
    ProgressionUpdate,
} from "../../application/services/ProgressionService";
import type { SendChatMessageUseCase } from "../../application/use-cases/chat/SendChatMessageUseCase";
import { RoomRole } from "../../domain/entities/RoomRole";
import { Track } from "../../domain/entities/Track";
import { Vote, type VoteType } from "../../domain/entities/Vote";
import {
    createAck,
    createError,
    createEvent,
} from "./protocol";
import type { WsPublisherLike } from "./WsPublisher";
import type { WsRoomDataServiceLike } from "./WsRoomDataService";
import type { WsStateStore } from "./WsStateStore";
import type {
    AuthenticatedBunWS,
    RoomRuntime,
    UserPresenceProfile,
} from "./types";

export type WsRoomAccessService = {
    getRoomAccessContext(userId: string, roomId: string): Promise<{
        queueLocked: boolean;
        role: string;
        roomRole: { hasPermission(permission: string): boolean };
    }>;
    assertRoomPermission(
        userId: string,
        roomId: string,
        permission: "send_chat" | "join_queue" | "manage_queue" | "mute_user" | "kick_user" | "ban_user" | "clear_chat",
    ): Promise<{
        queueLocked: boolean;
        role: any;
        roomRole: { hasPermission(permission: string): boolean };
    }>;
    hasQueueRestriction(userId: string, roomId: string): Promise<boolean>;
};

type WsCommandServiceDeps = {
    disconnectGraceMs: number;
    publisher: WsPublisherLike;
    roomAccess: WsRoomAccessService;
    roomData: WsRoomDataServiceLike & {
        rotatePlaylistTrack(playlistId: string, trackIds: string[]): Promise<void>;
    };
    sendChatMessageUseCase: Pick<SendChatMessageUseCase, "execute">;
    progressionService: Pick<ProgressionService, "awardXp">;
    state: WsStateStore;
};

export class WsCommandService {
    private readonly disconnectGraceMs: number;
    private readonly publisher: WsPublisherLike;
    private readonly roomAccess: WsRoomAccessService;
    private readonly roomData: WsCommandServiceDeps["roomData"];
    private readonly sendChatMessageUseCase: Pick<SendChatMessageUseCase, "execute">;
    private readonly progressionService: Pick<ProgressionService, "awardXp">;
    private readonly state: WsStateStore;

    constructor(deps: WsCommandServiceDeps) {
        this.disconnectGraceMs = deps.disconnectGraceMs;
        this.publisher = deps.publisher;
        this.roomAccess = deps.roomAccess;
        this.roomData = deps.roomData;
        this.sendChatMessageUseCase = deps.sendChatMessageUseCase;
        this.progressionService = deps.progressionService;
        this.state = deps.state;
    }

    async handleJoinRoom(
        ws: AuthenticatedBunWS,
        payload: { roomId: string },
        requestId?: string,
    ) {
        if (!payload?.roomId || typeof payload.roomId !== "string") {
            ws.send(createError("roomId is required", requestId));
            return;
        }

        const previousRoomId = ws.data.roomId;
        const nextRoomId = payload.roomId;
        const joiningSameRoom = previousRoomId === nextRoomId;
        const existingMembers = this.state.getRoomMembers(nextRoomId);
        const alreadyPresent = existingMembers?.has(ws.data.userId) ?? false;

        await this.roomAccess.getRoomAccessContext(ws.data.userId, nextRoomId);

        if (!joiningSameRoom && !alreadyPresent) {
            const room = await this.roomData.getRoomRecord(nextRoomId);
            const activeUsersCount = existingMembers?.size ?? 0;

            if (activeUsersCount >= room.capacity) {
                ws.send(createError("Room is at full capacity", requestId));
                return;
            }
        }

        this.state.cancelPendingDisconnect(nextRoomId, ws.data.userId);
        const deferredRoomIds = this.state.getDeferredRoomIdsForUser(ws.data.userId);

        for (const deferredRoomId of deferredRoomIds) {
            if (deferredRoomId === nextRoomId || deferredRoomId === previousRoomId) {
                continue;
            }

            await this.leaveRoomPresence(deferredRoomId, ws.data.userId, ws.data.username);
        }

        if (previousRoomId && previousRoomId !== nextRoomId) {
            ws.unsubscribe(`room:${previousRoomId}`);
            ws.data.roomId = undefined;
            await this.leaveRoomPresence(previousRoomId, ws.data.userId, ws.data.username);
        }

        if (previousRoomId !== nextRoomId) {
            ws.subscribe(`room:${nextRoomId}`);
            ws.data.roomId = nextRoomId;
        }

        let joinedPresence = false;

        if (!joiningSameRoom) {
            const profile = await this.roomData.getUserPresenceProfile(
                ws.data.userId,
                nextRoomId,
                this.state.getUserSocket(ws.data.userId)?.data.username ?? ws.data.username,
            );
            joinedPresence = this.state.addPresence(nextRoomId, ws.data.userId, profile);
        }

        const runtimeSnapshot = await this.roomData.buildRoomSnapshot(
            nextRoomId,
            this.state.getRoomMembers(nextRoomId),
            this.state.getRoomRuntime(nextRoomId),
        );
        const clientVote =
            this.state.getRoomRuntime(nextRoomId).votes.getReactionVote(ws.data.userId)?.type ?? null;
        const clientGrab = this.state.getRoomRuntime(nextRoomId).votes.getGrab(ws.data.userId);

        ws.send(createAck("join_room", requestId || "", { roomId: nextRoomId }));
        ws.send(
            createEvent(
                "room_state_snapshot",
                {
                    ...runtimeSnapshot,
                    clientVote,
                    clientGrabbed: Boolean(clientGrab),
                    clientGrabPlaylistId: clientGrab?.playlistId ?? null,
                }
            ),
        );

        if (joinedPresence) {
            const member = this.state.getRoomMember(nextRoomId, ws.data.userId);
            this.publisher.publishToRoom(
                nextRoomId,
                createEvent("user_joined", {
                    userId: ws.data.userId,
                    username: member?.username ?? ws.data.username,
                    avatar: member?.avatar ?? null,
                    role: member?.role ?? "user",
                    platformRole: member?.platformRole ?? "none",
                }),
            );
        }
    }

    async handleLeaveRoom(ws: AuthenticatedBunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createAck("leave_room", requestId || "", { roomId: null }));
            return;
        }

        const roomId = ws.data.roomId;
        this.state.cancelPendingDisconnect(roomId, ws.data.userId);
        ws.unsubscribe(`room:${roomId}`);
        ws.data.roomId = undefined;

        const removed = this.state.releasePresence(roomId, ws.data.userId);
        if (removed === "removed") {
            const queueChanged = await this.removeUserFromQueue(roomId, ws.data.userId);
            if (queueChanged) {
                await this.publishRoomSnapshot(roomId);
            }

            this.publisher.publishToRoom(
                roomId,
                createEvent("user_left", {
                    userId: ws.data.userId,
                    username: ws.data.username,
                }),
            );
        }

        ws.send(createAck("leave_room", requestId || "", { roomId }));
    }

    async handleSendChat(
        ws: AuthenticatedBunWS,
        payload: { content: string },
        requestId?: string,
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const access = await this.roomAccess.assertRoomPermission(
            ws.data.userId,
            ws.data.roomId,
            "send_chat",
        );

        if (!access.roomRole.hasPermission("send_chat")) {
            ws.send(createError("You cannot chat in this room", requestId));
            return;
        }

        const activeMute = await this.roomData.getActiveMute(ws.data.roomId, ws.data.userId);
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
            this.state.getRoomMember(ws.data.roomId, ws.data.userId) ??
            (await this.roomData.getUserPresenceProfile(
                ws.data.userId,
                ws.data.roomId,
                ws.data.username,
            ));

        this.publisher.publishToRoom(
            ws.data.roomId,
            createEvent("message_created", {
                id: result.id,
                roomId: result.roomId,
                userId: result.userId,
                username: member.username,
                avatar: member.avatar,
                role: member.role,
                platformRole: member.platformRole,
                content: result.content,
                timestamp: result.timestamp.toISOString(),
            }),
        );
    }

    async handleJoinQueue(ws: AuthenticatedBunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const roomId = ws.data.roomId;
        const access = await this.roomAccess.assertRoomPermission(
            ws.data.userId,
            roomId,
            "join_queue",
        );
        const runtime = this.state.getRoomRuntime(roomId);

        if (access.queueLocked && !access.roomRole.hasPermission("bypass_queue_lock")) {
            ws.send(createError("The DJ queue is locked for regular users", requestId));
            return;
        }

        if (await this.roomAccess.hasQueueRestriction(ws.data.userId, roomId)) {
            ws.send(createError("You are blocked from the DJ queue in this room", requestId));
            return;
        }

        const playlist = await this.roomData.getPlayablePlaylistHead(ws.data.userId);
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

    async handleLeaveQueue(ws: AuthenticatedBunWS, requestId?: string) {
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

    async handleReorderQueue(
        ws: AuthenticatedBunWS,
        payload: { targetUserId: string; toPosition: number },
        requestId?: string,
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        await this.roomAccess.assertRoomPermission(
            ws.data.userId,
            ws.data.roomId,
            "manage_queue",
        );

        if (!payload?.targetUserId || typeof payload.targetUserId !== "string") {
            ws.send(createError("targetUserId is required", requestId));
            return;
        }

        if (!Number.isInteger(payload.toPosition)) {
            ws.send(createError("toPosition must be an integer", requestId));
            return;
        }

        const runtime = this.state.getRoomRuntime(ws.data.roomId);
        const queue = runtime.queue.queue;
        const currentDjId = runtime.playback.djId;
        const isCurrentDjPinned = Boolean(
            runtime.playback.track && currentDjId && queue[0] === currentDjId,
        );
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

        const actor =
            this.state.getRoomMember(ws.data.roomId, ws.data.userId) ??
            (await this.roomData.getUserPresenceProfile(
                ws.data.userId,
                ws.data.roomId,
                ws.data.username,
            ));
        const target =
            this.state.getRoomMember(ws.data.roomId, payload.targetUserId) ??
            (await this.roomData.getUserPresenceProfile(payload.targetUserId, ws.data.roomId));

        await this.roomData.writeAuditLog(
            ws.data.roomId,
            ws.data.userId,
            "queue_reordered",
            payload.targetUserId,
            {
                fromPosition: currentIndex,
                toPosition: nextIndex,
            },
        );

        this.publisher.publishToRoom(
            ws.data.roomId,
            createEvent("queue_reordered", {
                queue: runtime.queue.queue,
                actorUserId: ws.data.userId,
                targetUserId: payload.targetUserId,
                fromPosition: currentIndex,
                toPosition: nextIndex,
            }),
        );

        this.publisher.publishSystemMessage(
            ws.data.roomId,
            `${actor.username} moveu ${target.username} para a posição ${nextIndex + 1} da fila.`,
        );

        ws.send(createAck("reorder_queue", requestId || "", { queue: runtime.queue.queue }));
    }

    async handleMuteUser(
        ws: AuthenticatedBunWS,
        payload: { targetUserId: string; reason?: string; durationMs?: number },
        requestId?: string,
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const target = await this.requireModerationTarget(
            ws.data.userId,
            ws.data.roomId,
            payload.targetUserId,
            "mute_user",
        );
        const muteDurationMs = Math.max(60_000, payload.durationMs ?? 15 * 60_000);
        const expiresAt = new Date(Date.now() + muteDurationMs);
        const reason = payload.reason?.trim() || "Muted by room staff";

        await this.roomData.createMute({
            roomId: ws.data.roomId,
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason,
            expiresAt,
        });

        await this.roomData.writeAuditLog(
            ws.data.roomId,
            ws.data.userId,
            "mute_user",
            payload.targetUserId,
            {
                targetRole: target.role,
                reason: payload.reason?.trim() || null,
                durationMs: muteDurationMs,
            },
        );

        this.publisher.publishToRoom(
            ws.data.roomId,
            createEvent("user_muted", {
                userId: payload.targetUserId,
                moderatorId: ws.data.userId,
                reason: payload.reason?.trim() || null,
                expiresAt: expiresAt.toISOString(),
            }),
        );

        ws.send(
            createAck("mute_user", requestId || "", {
                userId: payload.targetUserId,
                expiresAt: expiresAt.toISOString(),
            }),
        );
    }

    async handleKickUser(
        ws: AuthenticatedBunWS,
        payload: { targetUserId: string; reason?: string },
        requestId?: string,
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const target = await this.requireModerationTarget(
            ws.data.userId,
            ws.data.roomId,
            payload.targetUserId,
            "kick_user",
        );

        await this.roomData.writeAuditLog(
            ws.data.roomId,
            ws.data.userId,
            "kick_user",
            payload.targetUserId,
            {
                targetRole: target.role,
                reason: payload.reason?.trim() || null,
            },
        );

        await this.ejectUserFromRoom(ws.data.roomId, payload.targetUserId, "user_kicked", {
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason: payload.reason?.trim() || null,
        });

        ws.send(createAck("kick_user", requestId || "", { userId: payload.targetUserId }));
    }

    async handleBanUser(
        ws: AuthenticatedBunWS,
        payload: { targetUserId: string; reason?: string; durationMs?: number },
        requestId?: string,
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const target = await this.requireModerationTarget(
            ws.data.userId,
            ws.data.roomId,
            payload.targetUserId,
            "ban_user",
        );
        const expiresAt =
            typeof payload.durationMs === "number" && payload.durationMs > 0
                ? new Date(Date.now() + Math.max(payload.durationMs, 60_000))
                : null;
        const reason = payload.reason?.trim() || "Banned by room staff";

        await this.roomData.createBan({
            roomId: ws.data.roomId,
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason,
            expiresAt,
        });

        await this.roomData.writeAuditLog(
            ws.data.roomId,
            ws.data.userId,
            "ban_user",
            payload.targetUserId,
            {
                targetRole: target.role,
                reason: payload.reason?.trim() || null,
                durationMs: payload.durationMs ?? null,
            },
        );

        await this.ejectUserFromRoom(ws.data.roomId, payload.targetUserId, "user_banned", {
            userId: payload.targetUserId,
            moderatorId: ws.data.userId,
            reason: payload.reason?.trim() || null,
            expiresAt: expiresAt?.toISOString() ?? null,
        });

        ws.send(
            createAck("ban_user", requestId || "", {
                userId: payload.targetUserId,
                expiresAt: expiresAt?.toISOString() ?? null,
            }),
        );
    }

    async handleClearChat(ws: AuthenticatedBunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        await this.roomAccess.assertRoomPermission(
            ws.data.userId,
            ws.data.roomId,
            "clear_chat",
        );

        await this.roomData.clearChat(ws.data.roomId);
        await this.roomData.writeAuditLog(
            ws.data.roomId,
            ws.data.userId,
            "clear_chat",
            null,
            {},
        );

        this.publisher.publishToRoom(
            ws.data.roomId,
            createEvent("chat_cleared", {
                moderatorId: ws.data.userId,
            }),
        );

        ws.send(createAck("clear_chat", requestId || "", { roomId: ws.data.roomId }));
    }

    async handleVote(
        ws: AuthenticatedBunWS,
        payload: { type: VoteType; active?: boolean; playlistId?: string | null },
        requestId?: string,
    ) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        if (!payload || !["woot", "meh", "grab"].includes(payload.type)) {
            ws.send(createError("Vote type is invalid", requestId));
            return;
        }

        const runtime = this.state.getRoomRuntime(ws.data.roomId);
        const track = runtime.playback.track;
        const previousReaction = runtime.votes.getReactionVote(ws.data.userId)?.type ?? null;
        const wasGrabbed = runtime.votes.hasGrab(ws.data.userId);

        if (!track) {
            ws.send(createError("No track is playing", requestId));
            return;
        }

        if (payload.type === "grab") {
            const nextGrabActive =
                typeof payload.active === "boolean"
                    ? payload.active
                    : !wasGrabbed;

            if (nextGrabActive) {
                runtime.votes.setGrab(ws.data.userId, payload.playlistId ?? null);
            } else {
                runtime.votes.clearGrab(ws.data.userId);
            }

            this.publisher.publishToRoom(
                ws.data.roomId,
                createEvent("votes_snapshot", runtime.votes.toJSON()),
            );

            let progression: ProgressionUpdate | null = null;
            if (nextGrabActive && !wasGrabbed) {
                progression = await this.progressionService.awardXp(
                    ws.data.userId,
                    "vote_grab",
                    getVoteXpOptions(
                        {
                            source: track.source,
                            sourceId: track.sourceId,
                            durationMs: track.durationMs,
                        },
                        "grab",
                    ),
                );
            }

            this.publisher.publishProgressionUpdate(progression);
            ws.send(
                createAck("vote", requestId || "", {
                    type: payload.type,
                    active: nextGrabActive,
                    playlistId: nextGrabActive ? payload.playlistId ?? null : null,
                }),
            );
            return;
        }

        runtime.votes.setReactionVote(
            Vote.create({
                userId: ws.data.userId,
                roomId: ws.data.roomId,
                trackId: track.id,
                type: payload.type,
            }),
        );

        if (payload.type === "woot") {
            this.publisher.publishToRoom(
                ws.data.roomId,
                createEvent("vote_updated", {
                    userId: ws.data.userId,
                    type: payload.type,
                }),
            );
        }
        this.publisher.publishToRoom(
            ws.data.roomId,
            createEvent("votes_snapshot", runtime.votes.toJSON()),
        );

        if (payload.type !== previousReaction) {
            let progression: ProgressionUpdate | null = null;

            if (payload.type === "woot") {
                progression = await this.progressionService.awardXp(
                    ws.data.userId,
                    "vote_woot",
                    getVoteXpOptions(
                        {
                            source: track.source,
                            sourceId: track.sourceId,
                            durationMs: track.durationMs,
                        },
                        "woot",
                    ),
                );
            }

            this.publisher.publishProgressionUpdate(progression);
        }

        ws.send(createAck("vote", requestId || "", { type: payload.type, active: true }));
    }

    async handleSocketClose(ws: AuthenticatedBunWS) {
        this.state.unregisterSocket(ws);

        if (!ws.data.roomId) {
            return;
        }

        const roomId = ws.data.roomId;
        ws.unsubscribe(`room:${roomId}`);
        const released = this.state.releasePresence(roomId, ws.data.userId, {
            defer: true,
        });

        if (released !== "deferred") {
            return;
        }

        this.state.schedulePendingDisconnect(
            roomId,
            ws.data.userId,
            this.disconnectGraceMs,
            async () => {
                await this.finalizePendingDisconnect(
                    roomId,
                    ws.data.userId,
                    ws.data.username,
                );
            },
        );
    }

    async tickRooms() {
        for (const [roomId, runtime] of this.state.getRoomRuntimeEntries()) {
            if (!runtime.playback.track) {
                continue;
            }

            const now = Date.now();
            if (runtime.playback.hasEnded(now)) {
                await this.rewardCompletedDjPlayback(runtime, now);
                await this.advancePlayback(roomId);
                await this.publishRoomSnapshot(roomId);
            }
        }
    }

    async syncRoomSnapshot(roomId: string) {
        await this.publishRoomSnapshot(roomId);
    }

    async syncUserPresence(roomId: string, userId: string) {
        const updatedProfile = await this.roomData.getUserPresenceProfile(
            userId,
            roomId,
        );
        const updated = this.state.updatePresence(roomId, userId, updatedProfile);

        if (!updated) {
            return;
        }

        this.publisher.publishToRoom(
            roomId,
            createEvent("user_updated", {
                userId,
                username: updatedProfile.username,
                avatar: updatedProfile.avatar,
                role: updatedProfile.role,
                platformRole: updatedProfile.platformRole,
            }),
        );
    }

    async enforceQueueRestriction(roomId: string, userId: string) {
        const queueChanged = await this.removeUserFromQueue(roomId, userId);
        if (queueChanged) {
            await this.publishRoomSnapshot(roomId);
        }
    }

    private async removeUserFromQueue(roomId: string, userId: string) {
        const runtime = this.state.getRoomRuntime(roomId);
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

    private async leaveRoomPresence(roomId: string, userId: string, username: string) {
        this.state.cancelPendingDisconnect(roomId, userId);
        const removed = this.state.releasePresence(roomId, userId);

        if (removed !== "removed") {
            return removed;
        }

        const queueChanged = await this.removeUserFromQueue(roomId, userId);
        if (queueChanged) {
            await this.publishRoomSnapshot(roomId);
        }

        this.publisher.publishToRoom(
            roomId,
            createEvent("user_left", {
                userId,
                username,
            }),
        );

        return removed;
    }

    private async advancePlayback(roomId: string) {
        const runtime = this.state.getRoomRuntime(roomId);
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
        const runtime = this.state.getRoomRuntime(roomId);

        while (runtime.queue.length > 0) {
            const djId = runtime.queue.peekCurrentDj();
            if (!djId) {
                break;
            }

            const playlist = await this.roomData.getPlayablePlaylistHead(djId);
            if (!playlist) {
                runtime.queue.leave(djId);
                continue;
            }

            runtime.playback.play(playlist.track, djId, Date.now());
            runtime.votes.reset();
            await this.roomData.rotatePlaylistTrack(playlist.playlistId, playlist.trackIds);
            return;
        }

        runtime.playback.stop();
        runtime.votes.reset();
    }

    private async requireModerationTarget(
        actorUserId: string,
        roomId: string,
        targetUserId: string | undefined,
        permission: "mute_user" | "kick_user" | "ban_user",
    ): Promise<UserPresenceProfile> {
        if (!targetUserId || typeof targetUserId !== "string") {
            throw new Error("targetUserId is required");
        }

        if (actorUserId === targetUserId) {
            throw new Error("You cannot moderate yourself");
        }

        if (!this.state.getRoomMembers(roomId)?.has(targetUserId)) {
            throw new Error("Target user is not currently in the room");
        }

        const actorAccess = await this.roomAccess.assertRoomPermission(
            actorUserId,
            roomId,
            permission,
        );
        const targetProfile = await this.roomData.getUserPresenceProfile(targetUserId, roomId);

        if (!RoomRole.canManage(actorAccess.role, targetProfile.role)) {
            throw new Error("You cannot moderate a user with the same or higher role");
        }

        return targetProfile;
    }

    private async ejectUserFromRoom(
        roomId: string,
        userId: string,
        eventName: "user_kicked" | "user_banned",
        payload: Record<string, unknown>,
    ) {
        this.state.cancelPendingDisconnect(roomId, userId);
        const username = this.state.getRoomMember(roomId, userId)?.username ?? userId;

        let hadRoomSocket = false;
        for (const socket of this.state.getSockets()) {
            if (socket.data.userId !== userId || socket.data.roomId !== roomId) {
                continue;
            }

            hadRoomSocket = true;
            socket.unsubscribe(`room:${roomId}`);
            socket.data.roomId = undefined;
            socket.send(createEvent(eventName, payload));
        }

        const removedPresence = this.state.forceRemovePresence(roomId, userId);
        const queueChanged = await this.removeUserFromQueue(roomId, userId);

        if (removedPresence || hadRoomSocket) {
            this.publisher.publishToRoom(
                roomId,
                createEvent("user_left", {
                    userId,
                    username,
                }),
            );
        }

        if (removedPresence || queueChanged) {
            await this.publishRoomSnapshot(roomId);
        }
    }

    private async rewardCompletedDjPlayback(runtime: RoomRuntime, currentServerTimeMs: number) {
        const track = runtime.playback.track;
        const djId = runtime.playback.djId;

        if (!track || !djId) {
            return;
        }

        const playedMs = runtime.playback.getCurrentPositionMs(currentServerTimeMs);
        if (
            !isDjPlaybackEligibleForXp(
                {
                    source: track.source,
                    sourceId: track.sourceId,
                    durationMs: track.durationMs,
                },
                playedMs,
            )
        ) {
            return;
        }

        this.publisher.publishProgressionUpdate(
            await this.progressionService.awardXp(
                djId,
                "dj_track_played",
                getDjPlaybackXpOptions({
                    source: track.source,
                    sourceId: track.sourceId,
                }),
            ),
        );
    }

    private async publishRoomSnapshot(roomId: string) {
        this.publisher.publishToRoom(
            roomId,
            createEvent(
                "room_state_snapshot",
                await this.roomData.buildRoomSnapshot(
                    roomId,
                    this.state.getRoomMembers(roomId),
                    this.state.getRoomRuntime(roomId),
                ),
            ),
        );
    }

    private async finalizePendingDisconnect(roomId: string, userId: string, username: string) {
        const removed = this.state.removeDeferredPresence(roomId, userId);
        if (!removed) {
            return;
        }

        const queueChanged = await this.removeUserFromQueue(roomId, userId);
        if (queueChanged) {
            await this.publishRoomSnapshot(roomId);
        }

        this.publisher.publishToRoom(
            roomId,
            createEvent("user_left", { userId, username }),
        );
    }
}

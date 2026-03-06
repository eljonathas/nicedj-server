import type { ServerWebSocket } from "bun";
import { and, asc, eq } from "drizzle-orm";
import { SendChatMessageUseCase } from "../../application/use-cases/chat/SendChatMessageUseCase";
import { PlaybackState } from "../../domain/entities/PlaybackState";
import { RoomQueue } from "../../domain/entities/RoomQueue";
import { Track } from "../../domain/entities/Track";
import { Vote, type VoteType } from "../../domain/entities/Vote";
import { VoteSnapshot } from "../../domain/services/VoteSnapshot";
import { JwtService } from "../../infra/auth/JwtService";
import { db } from "../../infra/db";
import { MediaResolverService } from "../../infra/media/MediaResolverService";
import {
    playlistTracksTable,
    playlistsTable,
    roomRolesTable,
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
    role: string;
    connections: number;
};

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

export class WsGateway {
    private activeSockets: Set<BunWS> = new Set();
    private connections: Map<string, BunWS> = new Map();
    private roomMembers: Map<string, Map<string, RoomPresenceEntry>> = new Map();
    private roomRuntime: Map<string, RoomRuntime> = new Map();
    private jwtService: JwtService;
    private mediaResolver = new MediaResolverService();

    constructor(
        private sendChatMessageUseCase: SendChatMessageUseCase,
        jwtService?: JwtService
    ) {
        this.jwtService = jwtService || new JwtService();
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

                case "vote":
                    this.handleVote(ws, parsed.payload as { type: VoteType }, requestId);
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

        const previousRoomId = ws.data.roomId;
        const nextRoomId = payload.roomId;

        if (previousRoomId && previousRoomId !== nextRoomId) {
            ws.unsubscribe(`room:${previousRoomId}`);
            const removed = this.removePresence(previousRoomId, ws.data.userId);
            ws.data.roomId = undefined;

            if (removed) {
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
                    role: member?.role ?? "guest",
                })
            );
        }
    }

    private async handleLeaveRoom(ws: BunWS, requestId?: string) {
        if (!ws.data.roomId) {
            ws.send(createError("Not in a room", requestId));
            return;
        }

        const roomId = ws.data.roomId;
        ws.unsubscribe(`room:${roomId}`);
        ws.data.roomId = undefined;

        const removed = this.removePresence(roomId, ws.data.userId);

        if (removed) {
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

        const result = await this.sendChatMessageUseCase.execute({
            roomId: ws.data.roomId,
            userId: ws.data.userId,
            content: payload.content,
            skipMembershipCheck: true,
        });

        const chatEvent = createEvent("message_created", {
            id: result.id,
            userId: result.userId,
            username: ws.data.username,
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
        const runtime = this.getRoomRuntime(roomId);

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

    private handleVote(ws: BunWS, payload: { type: VoteType }, requestId?: string) {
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
        const removed = this.removePresence(roomId, ws.data.userId);
        ws.unsubscribe(`room:${roomId}`);

        if (!removed) {
            return;
        }

        const queueChanged = await this.removeUserFromQueue(roomId, ws.data.userId);
        if (queueChanged) {
            await this.publishRoomSnapshot(roomId);
        }

        this.publishToRoom(
            roomId,
            createEvent("user_left", { userId: ws.data.userId, username: ws.data.username })
        );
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

            if (runtime.playback.hasEnded(Date.now())) {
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
        const users = await db
            .select({
                username: usersTable.username,
                avatar: usersTable.avatar,
            })
            .from(usersTable)
            .where(eq(usersTable.id, userId));

        const roles = await db
            .select({ role: roomRolesTable.role })
            .from(roomRolesTable)
            .where(and(eq(roomRolesTable.userId, userId), eq(roomRolesTable.roomId, roomId)));

        return {
            username: users[0]?.username ?? this.connections.get(userId)?.data.username ?? userId,
            avatar: users[0]?.avatar ?? null,
            role: roles[0]?.role ?? "guest",
        };
    }

    private addPresence(
        roomId: string,
        userId: string,
        profile: { username: string; avatar: string | null; role: string }
    ): boolean {
        const roomMap = this.roomMembers.get(roomId) || new Map<string, RoomPresenceEntry>();
        const existing = roomMap.get(userId);

        if (existing) {
            roomMap.set(userId, {
                username: profile.username,
                avatar: profile.avatar,
                role: profile.role,
                connections: existing.connections + 1,
            });
            this.roomMembers.set(roomId, roomMap);
            return false;
        }

        roomMap.set(userId, {
            username: profile.username,
            avatar: profile.avatar,
            role: profile.role,
            connections: 1,
        });
        this.roomMembers.set(roomId, roomMap);
        return true;
    }

    private removePresence(roomId: string, userId: string): boolean {
        const roomMap = this.roomMembers.get(roomId);
        if (!roomMap) return false;

        const existing = roomMap.get(userId);
        if (!existing) return false;

        if (existing.connections > 1) {
            roomMap.set(userId, {
                username: existing.username,
                avatar: existing.avatar,
                role: existing.role,
                connections: existing.connections - 1,
            });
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
        const now = Date.now();
        const playback = runtime.playback.track
            ? await this.buildPlaybackPayload(roomId, runtime.playback, now)
            : null;

        return {
            roomId,
            users: roomMap
                ? Array.from(roomMap.entries()).map(([id, member]) => ({
                    id,
                    username: member.username,
                    avatar: member.avatar,
                    role: member.role,
                }))
                : [],
            queue: runtime.queue.queue,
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

    private async publishRoomSnapshot(roomId: string) {
        this.publishToRoom(roomId, createEvent("room_state_snapshot", await this.buildRoomSnapshot(roomId)));
    }
}

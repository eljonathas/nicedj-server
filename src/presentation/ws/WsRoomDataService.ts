import { and, asc, eq, gt } from "drizzle-orm";
import { db } from "../../infra/db";
import { MediaResolverService } from "../../infra/media/MediaResolverService";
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
    normalizePlatformRoleName,
    type PlatformRoleName,
} from "../../domain/entities/PlatformRole";
import {
    normalizeRoomRoleName,
    RoomRole,
    type RoomRoleName,
} from "../../domain/entities/RoomRole";
import { PlaybackState } from "../../domain/entities/PlaybackState";
import { Track } from "../../domain/entities/Track";
import type { PlaylistHead, RoomPresenceEntry, RoomRuntime, UserPresenceProfile } from "./types";

export type WsRoomRecord = {
    id: string;
    ownerId: string;
    ownerUsername: string | null;
    name: string;
    slug: string;
    description: string;
    queueLocked: boolean;
    capacity: number;
};

export type WsRoomDataServiceLike = {
    getRoomRecord(roomId: string): Promise<WsRoomRecord>;
    getPlayablePlaylistHead(userId: string): Promise<PlaylistHead | null>;
    getActiveMute(roomId: string, userId: string): Promise<{ id: string; expiresAt: Date } | null>;
    writeAuditLog(
        roomId: string,
        actorId: string,
        action: string,
        targetId: string | null,
        details: Record<string, unknown>,
    ): Promise<void>;
    createMute(input: {
        roomId: string;
        userId: string;
        moderatorId: string;
        reason: string;
        expiresAt: Date;
    }): Promise<void>;
    createBan(input: {
        roomId: string;
        userId: string;
        moderatorId: string;
        reason: string;
        expiresAt: Date | null;
    }): Promise<void>;
    clearChat(roomId: string): Promise<void>;
    getUserPresenceProfile(
        userId: string,
        roomId: string,
        fallbackUsername?: string,
    ): Promise<UserPresenceProfile>;
    buildRoomSnapshot(
        roomId: string,
        members: Map<string, RoomPresenceEntry> | undefined,
        runtime: RoomRuntime,
    ): Promise<Record<string, unknown>>;
};

export class WsRoomDataService implements WsRoomDataServiceLike {
    constructor(private readonly mediaResolver = new MediaResolverService()) { }

    async getRoomRecord(roomId: string): Promise<WsRoomRecord> {
        const rooms = await db
            .select({
                id: roomsTable.id,
                ownerId: roomsTable.ownerId,
                ownerUsername: usersTable.username,
                name: roomsTable.name,
                slug: roomsTable.slug,
                description: roomsTable.description,
                queueLocked: roomsTable.queueLocked,
                capacity: roomsTable.capacity,
            })
            .from(roomsTable)
            .leftJoin(usersTable, eq(usersTable.id, roomsTable.ownerId))
            .where(eq(roomsTable.id, roomId));

        const room = rooms[0];
        if (!room) {
            throw new Error("Room not found");
        }

        return room;
    }

    async getPlayablePlaylistHead(userId: string): Promise<PlaylistHead | null> {
        const playlists = await db
            .select({
                id: playlistsTable.id,
                isActive: playlistsTable.isActive,
            })
            .from(playlistsTable)
            .where(eq(playlistsTable.userId, userId));

        const prioritizedPlaylists = [...playlists].sort(
            (left, right) => Number(right.isActive) - Number(left.isActive),
        );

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
                .innerJoin(
                    tracksTable,
                    eq(playlistTracksTable.trackId, tracksTable.id),
                )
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

    async getActiveMute(roomId: string, userId: string) {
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
                    gt(mutesTable.expiresAt, now),
                ),
            );

        return records[0] ?? null;
    }

    async writeAuditLog(
        roomId: string,
        actorId: string,
        action: string,
        targetId: string | null,
        details: Record<string, unknown>,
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

    async createMute(input: {
        roomId: string;
        userId: string;
        moderatorId: string;
        reason: string;
        expiresAt: Date;
    }) {
        await db.insert(mutesTable).values({
            id: crypto.randomUUID(),
            roomId: input.roomId,
            userId: input.userId,
            moderatorId: input.moderatorId,
            reason: input.reason,
            expiresAt: input.expiresAt,
            createdAt: new Date(),
        });
    }

    async createBan(input: {
        roomId: string;
        userId: string;
        moderatorId: string;
        reason: string;
        expiresAt: Date | null;
    }) {
        await db.insert(bansTable).values({
            id: crypto.randomUUID(),
            roomId: input.roomId,
            userId: input.userId,
            moderatorId: input.moderatorId,
            reason: input.reason,
            expiresAt: input.expiresAt,
            createdAt: new Date(),
        });
    }

    async clearChat(roomId: string) {
        await db
            .delete(chatMessagesTable)
            .where(eq(chatMessagesTable.roomId, roomId));
    }

    async getUserPresenceProfile(
        userId: string,
        roomId: string,
        fallbackUsername?: string,
    ): Promise<UserPresenceProfile> {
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
            .where(
                and(
                    eq(roomRolesTable.userId, userId),
                    eq(roomRolesTable.roomId, roomId),
                ),
            );

        return {
            username: users[0]?.username ?? fallbackUsername ?? userId,
            avatar: await resolveUserAvatar(users[0]?.avatar),
            role: normalizeRoomRoleName(roles[0]?.role, {
                fallback: "user",
                isRoomOwner: room.ownerId === userId,
            }),
            platformRole: normalizePlatformRoleName(users[0]?.platformRole),
        };
    }

    async buildRoomSnapshot(
        roomId: string,
        members: Map<string, RoomPresenceEntry> | undefined,
        runtime: RoomRuntime,
    ) {
        const room = await this.getRoomRecord(roomId);
        const now = Date.now();
        const playback = runtime.playback.track
            ? await this.buildPlaybackPayload(roomId, runtime.playback, now, members)
            : null;

        return {
            roomId,
            roomName: room.name,
            roomSlug: room.slug,
            roomDescription: room.description,
            ownerId: room.ownerId,
            ownerUsername: room.ownerUsername,
            users: members
                ? Array.from(members.entries())
                      .map(([id, member]) => ({
                          id,
                          username: member.username,
                          avatar: member.avatar,
                          role: member.role,
                          platformRole: member.platformRole,
                      }))
                      .sort((left, right) => {
                          const roleDelta =
                              RoomRole.getRoleHierarchy().indexOf(
                                  right.role as RoomRoleName,
                              ) -
                              RoomRole.getRoleHierarchy().indexOf(
                                  left.role as RoomRoleName,
                              );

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

    async rotatePlaylistTrack(playlistId: string, trackIds: string[]) {
        if (trackIds.length <= 1) {
            return;
        }

        const firstTrackId = trackIds[0];
        if (!firstTrackId) {
            return;
        }

        const nextOrder = [...trackIds.slice(1), firstTrackId];
        const entries = await db
            .select({
                id: playlistTracksTable.id,
                trackId: playlistTracksTable.trackId,
            })
            .from(playlistTracksTable)
            .where(eq(playlistTracksTable.playlistId, playlistId))
            .orderBy(asc(playlistTracksTable.position));

        const entryIdsByTrackId = new Map(
            entries.map((entry) => [entry.trackId, entry.id]),
        );

        for (const [position, trackId] of nextOrder.entries()) {
            const entryId = entryIdsByTrackId.get(trackId);
            if (!entryId) {
                continue;
            }

            await db
                .update(playlistTracksTable)
                .set({ position })
                .where(eq(playlistTracksTable.id, entryId));
        }
    }

    private async promotePlaylistToActive(userId: string, playlistId: string) {
        await db
            .update(playlistsTable)
            .set({ isActive: false })
            .where(eq(playlistsTable.userId, userId));
        await db
            .update(playlistsTable)
            .set({ isActive: true })
            .where(eq(playlistsTable.id, playlistId));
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

            const refreshedTrack = await this.mediaResolver.resolveYouTubeId(
                track.sourceId,
            );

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

    private isLegacyMockTrack(track: {
        source: string;
        title: string;
        artist: string;
    }) {
        return (
            track.source === "youtube" &&
            (track.title.includes("Mocked API") ||
                track.artist.includes("Mocked"))
        );
    }

    private async buildPlaybackPayload(
        roomId: string,
        playback: PlaybackState,
        serverTimeMs: number,
        members: Map<string, RoomPresenceEntry> | undefined,
    ) {
        const track = playback.track;
        const djId = playback.djId;

        if (!track || !djId) {
            return null;
        }

        const member = members?.get(djId);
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
}

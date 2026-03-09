import { beforeEach, describe, expect, it, mock } from "bun:test";
import { RoomRole } from "../../domain/entities/RoomRole";
import { VoteSnapshot } from "../../domain/services/VoteSnapshot";
import { PlaybackState } from "../../domain/entities/PlaybackState";
import { RoomQueue } from "../../domain/entities/RoomQueue";
import { WsCommandService } from "./WsCommandService";
import { WsStateStore } from "./WsStateStore";

describe("WsCommandService", () => {
    let state: WsStateStore;
    let publisher: any;
    let roomAccess: any;
    let roomData: any;
    let sendChatMessageUseCase: any;
    let progressionService: any;
    let service: WsCommandService;

    beforeEach(() => {
        state = new WsStateStore();
        publisher = {
            publishToRoom: mock(() => { }),
            publishToUser: mock(() => { }),
            publishSystemMessage: mock(() => { }),
            publishProgressionUpdate: mock(() => { }),
        };
        roomAccess = {
            getRoomAccessContext: mock(async () => ({
                queueLocked: false,
                role: "host",
                roomRole: new RoomRole("user-1", "room-1", "host"),
            })),
            assertRoomPermission: mock(async () => ({
                queueLocked: false,
                role: "host",
                roomRole: new RoomRole("user-1", "room-1", "host"),
            })),
            hasQueueRestriction: mock(async () => false),
        };
        roomData = {
            getRoomRecord: mock(async () => ({
                ownerId: "owner-1",
                queueLocked: false,
                capacity: 50,
            })),
            getUserPresenceProfile: mock(async () => ({
                username: "alice",
                avatar: "/avatar.png",
                role: "host",
                platformRole: "developer",
            })),
            buildRoomSnapshot: mock(async () => ({
                roomId: "room-1",
                users: [],
                queue: [],
                playback: null,
                votes: {
                    woots: 0,
                    mehs: 0,
                    grabs: 0,
                    wootUserIds: [],
                },
            })),
            getPlayablePlaylistHead: mock(async () => null),
            getActiveMute: mock(async () => null),
            writeAuditLog: mock(async () => { }),
            createMute: mock(async () => { }),
            createBan: mock(async () => { }),
            clearChat: mock(async () => { }),
            rotatePlaylistTrack: mock(async () => { }),
        };
        sendChatMessageUseCase = {
            execute: mock(async () => ({
                id: "message-1",
                roomId: "room-1",
                userId: "user-1",
                content: "hello",
                timestamp: new Date("2026-03-07T00:00:00.000Z"),
            })),
        };
        progressionService = {
            awardXp: mock(async () => null),
        };

        service = new WsCommandService({
            disconnectGraceMs: 50,
            publisher,
            roomAccess,
            roomData,
            sendChatMessageUseCase,
            progressionService,
            state,
        });
    });

    it("joins a room and publishes the snapshot through the current socket", async () => {
        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
            },
            send: mock(() => { }),
            subscribe: mock(() => { }),
            unsubscribe: mock(() => { }),
        } as any;
        state.registerSocket(socket);

        await service.handleJoinRoom(socket, { roomId: "room-1" }, "req-1");

        expect(socket.data.roomId).toBe("room-1");
        expect(socket.subscribe.mock.calls[0]).toEqual(["room:room-1"]);
        expect(socket.send.mock.calls).toHaveLength(2);
        expect(publisher.publishToRoom.mock.calls[0]?.[0]).toBe("room-1");
    });

    it("publishes chat messages with the resolved presence profile", async () => {
        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
                roomId: "room-1",
            },
            send: mock(() => { }),
            subscribe: mock(() => { }),
            unsubscribe: mock(() => { }),
        } as any;

        await service.handleSendChat(socket, { content: "hello" }, "req-2");

        expect(sendChatMessageUseCase.execute.mock.calls[0]?.[0]).toMatchObject({
            roomId: "room-1",
            userId: "user-1",
            content: "hello",
        });
        expect(publisher.publishToRoom.mock.calls[0]?.[0]).toBe("room-1");
    });

    it("rejects joins when the room is already at capacity", async () => {
        (
            roomData.getRoomRecord as ReturnType<typeof mock>
        ).mockResolvedValueOnce({
            ownerId: "owner-1",
            queueLocked: false,
            capacity: 1,
        });
        state.addPresence("room-1", "resident-1", {
            username: "resident",
            avatar: "/resident.png",
            role: "user",
            platformRole: "none",
        });

        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
            },
            send: mock(() => { }),
            subscribe: mock(() => { }),
            unsubscribe: mock(() => { }),
        } as any;

        await service.handleJoinRoom(socket, { roomId: "room-1" }, "req-3");

        expect(socket.data.roomId).toBeUndefined();
        expect(socket.subscribe.mock.calls).toHaveLength(0);
        expect(socket.send.mock.calls[0]?.[0]).toContain(
            "Room is at full capacity",
        );
    });

    it("removes deferred presence and queue membership when joining another room explicitly", async () => {
        state.addPresence("room-1", "user-1", {
            username: "alice",
            avatar: null,
            role: "host",
            platformRole: "developer",
        });
        state.releasePresence("room-1", "user-1", { defer: true });
        state.getRoomRuntime("room-1").queue.join("user-1");

        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
            },
            send: mock(() => { }),
            subscribe: mock(() => { }),
            unsubscribe: mock(() => { }),
        } as any;
        state.registerSocket(socket);

        await service.handleJoinRoom(socket, { roomId: "room-2" }, "req-4");

        expect(state.getRoomMember("room-1", "user-1")).toBeNull();
        expect(state.getRoomRuntime("room-1").queue.queue.includes("user-1")).toBeFalse();
        expect(
            publisher.publishToRoom.mock.calls.some(
                ([roomId, payload]: [string, string]) =>
                    roomId === "room-1" &&
                    payload.includes('"event":"user_left"') &&
                    payload.includes('"userId":"user-1"'),
            ),
        ).toBeTrue();
    });

    it("rejects join_queue when the user is blocked from the DJ queue", async () => {
        (
            roomAccess.hasQueueRestriction as ReturnType<typeof mock>
        ).mockResolvedValueOnce(true);
        (
            roomData.getPlayablePlaylistHead as ReturnType<typeof mock>
        ).mockResolvedValueOnce({
            playlistId: "playlist-1",
            trackIds: ["track-1"],
            track: {
                id: "track-1",
                source: "youtube",
                sourceId: "abc",
                title: "Song",
                artist: "Artist",
                durationMs: 120000,
                thumbnailUrl: "",
            },
        });

        const socket = {
            data: {
                userId: "user-1",
                username: "alice",
                roomId: "room-1",
            },
            send: mock(() => { }),
            subscribe: mock(() => { }),
            unsubscribe: mock(() => { }),
        } as any;

        await service.handleJoinQueue(socket, "req-5");

        expect(
            socket.send.mock.calls.some(([payload]: [string]) =>
                payload.includes("blocked from the DJ queue"),
            ),
        ).toBeTrue();
        expect(state.getRoomRuntime("room-1").queue.queue).toEqual([]);
    });
});

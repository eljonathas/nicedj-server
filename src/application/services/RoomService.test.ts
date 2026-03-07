import { beforeEach, describe, expect, it, mock } from "bun:test";
import { RoomService } from "./RoomService";
import { RoomAccessService } from "./RoomAccessService";
import type { RoomAccessRepository } from "../ports/RoomAccessRepository";
import type { RoomQueryRepository } from "../ports/RoomQueryRepository";
import type { RoomAccessContext } from "./RoomAccessService";

describe("RoomService", () => {
    let roomQueryRepository: RoomQueryRepository;
    let roomAccessRepository: RoomAccessRepository;
    let roomAccessService: Pick<RoomAccessService, "getContext">;
    let createRoomUseCase: { execute: ReturnType<typeof mock> };
    let joinRoomUseCase: { execute: ReturnType<typeof mock> };
    let service: RoomService;

    beforeEach(() => {
        const accessContext: RoomAccessContext = {
            ownerId: "owner-1",
            queueLocked: false,
            isPrivate: false,
            role: "host",
            roomRole: { hasPermission: () => true } as any,
        };

        roomQueryRepository = {
            listVisibleRooms: mock(async () => []),
            findVisibleRoomBySlug: mock(async () => null),
        };
        roomAccessRepository = {
            findRoomById: mock(async () => null),
            findAssignedRole: mock(async () => null),
            hasActiveBan: mock(async () => false),
            assignRole: mock(async () => {}),
        };
        roomAccessService = {
            getContext: mock(async () => accessContext),
        };
        createRoomUseCase = {
            execute: mock(async (input) => ({
                id: "room-1",
                name: input.name,
                slug: input.slug,
                ownerId: input.ownerId,
            })),
        };
        joinRoomUseCase = {
            execute: mock(async () => {}),
        };

        service = new RoomService(
            roomQueryRepository,
            roomAccessService as RoomAccessService,
            roomAccessRepository,
            createRoomUseCase,
            joinRoomUseCase,
        );
    });

    it("assigns the host role after creating a room", async () => {
        const room = await service.createRoom({
            name: "room",
            slug: "room",
            description: "desc",
            ownerId: "owner-1",
            capacity: 50,
        });

        expect(room.id).toBe("room-1");
        expect(
            (roomAccessRepository.assignRole as ReturnType<typeof mock>).mock
                .calls[0],
        ).toEqual([{ userId: "owner-1", roomId: "room-1", role: "host" }]);
    });

    it("checks access before joining a room", async () => {
        await service.joinRoom({ roomId: "room-1", userId: "user-1" });

        expect(
            (roomAccessService.getContext as ReturnType<typeof mock>).mock
                .calls[0],
        ).toEqual(["user-1", "room-1"]);
        expect(
            (joinRoomUseCase.execute as ReturnType<typeof mock>).mock.calls[0],
        ).toEqual([{ roomId: "room-1", userId: "user-1" }]);
    });
});

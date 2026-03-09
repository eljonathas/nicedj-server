import { beforeEach, describe, expect, it, mock } from "bun:test";
import { RoomAccessError, RoomAccessService } from "./RoomAccessService";
import type { RoomAccessRepository } from "../ports/RoomAccessRepository";

describe("RoomAccessService", () => {
    let repository: RoomAccessRepository;
    let service: RoomAccessService;

    beforeEach(() => {
        repository = {
            findRoomById: mock(async () => ({
                id: "room-1",
                ownerId: "owner-1",
                queueLocked: false,
                isPrivate: false,
            })),
            findAssignedRole: mock(async () => null),
            hasActiveBan: mock(async () => false),
            hasQueueRestriction: mock(async () => false),
            assignRole: mock(async () => {}),
        };

        service = new RoomAccessService(repository);
    });

    it("returns an owner role when the room owner accesses the room", async () => {
        const access = await service.getContext("owner-1", "room-1");
        expect(access.role).toBe("host");
    });

    it("rejects banned users", async () => {
        (
            repository.hasActiveBan as ReturnType<typeof mock>
        ).mockResolvedValueOnce(true);
        await expect(service.getContext("user-1", "room-1")).rejects.toEqual(
            new RoomAccessError("You are banned from this room", 403),
        );
    });

    it("rejects private rooms without ownership or role", async () => {
        (
            repository.findRoomById as ReturnType<typeof mock>
        ).mockResolvedValueOnce({
            id: "room-1",
            ownerId: "owner-1",
            queueLocked: false,
            isPrivate: true,
        });

        await expect(service.getContext("guest-1", "room-1")).rejects.toEqual(
            new RoomAccessError("Room not found", 404),
        );
    });
});

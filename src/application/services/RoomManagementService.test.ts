import { beforeEach, describe, expect, it, mock } from "bun:test";
import { ForbiddenError } from "../errors/ApplicationError";
import { RoomManagementService } from "./RoomManagementService";
import type { RoomManagementRepository } from "../ports/RoomManagementRepository";
import type { RoomAccessContext } from "./RoomAccessService";

describe("RoomManagementService", () => {
    let repository: RoomManagementRepository;
    let roomAccessService: {
        getContext: ReturnType<typeof mock>;
        assertPermission: ReturnType<typeof mock>;
    };
    let service: RoomManagementService;

    beforeEach(() => {
        const coordinatorAccess: RoomAccessContext = {
            ownerId: "host-1",
            queueLocked: false,
            isPrivate: false,
            role: "coordinator",
            roomRole: {
                hasPermission: (permission: string) =>
                    [
                        "mute_user",
                        "clear_chat",
                        "manage_queue",
                        "manage_emojis",
                        "manage_roles",
                    ].includes(permission),
            } as any,
        };

        repository = {
            getRoom: mock(async () => ({
                id: "room-1",
                ownerId: "host-1",
                name: "Sala",
                slug: "sala",
                description: "desc",
                queueLocked: false,
            })),
            userExists: mock(async () => true),
            findAssignedRole: mock(async () => null),
            setRole: mock(async () => {}),
            clearRole: mock(async () => {}),
            listQueueRestrictionUserIds: mock(async () => []),
            setQueueRestriction: mock(async () => {}),
            clearQueueRestriction: mock(async () => {}),
            listCustomEmojis: mock(async () => []),
            findCustomEmojiById: mock(async () => null),
            findCustomEmojiByShortcode: mock(async () => null),
            createCustomEmoji: mock(async () => ({
                id: "emoji-1",
                shortcode: "party",
                imageUrl: "https://cdn.test/party.png",
                createdById: "staff-1",
                createdByUsername: "staff",
                createdAt: new Date("2026-03-09T00:00:00.000Z"),
            })),
            deleteCustomEmoji: mock(async () => {}),
            updateRoomSettings: mock(async () => {}),
            writeAuditLog: mock(async () => {}),
            listAuditLogs: mock(async () => []),
        };

        roomAccessService = {
            getContext: mock(async () => coordinatorAccess),
            assertPermission: mock(async () => coordinatorAccess),
        };

        service = new RoomManagementService(
            roomAccessService as any,
            repository,
        );
    });

    it("allows moderators to promote users up to resident dj", async () => {
        const result = await service.setRole(
            "staff-1",
            "room-1",
            "user-2",
            "resident_dj",
        );

        expect(result).toEqual({
            userId: "user-2",
            role: "resident_dj",
        });
        expect(
            (repository.setRole as ReturnType<typeof mock>).mock.calls[0]?.[0],
        ).toEqual({
            userId: "user-2",
            roomId: "room-1",
            role: "resident_dj",
        });
    });

    it("blocks moderators from assigning coordinator", async () => {
        await expect(
            service.setRole("staff-1", "room-1", "user-2", "coordinator"),
        ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it("stores queue restrictions for manageable targets", async () => {
        const result = await service.setQueueRestriction(
            "staff-1",
            "room-1",
            "user-2",
            true,
        );

        expect(result).toEqual({
            userId: "user-2",
            blocked: true,
        });
        expect(
            (repository.setQueueRestriction as ReturnType<typeof mock>).mock
                .calls[0]?.[0],
        ).toEqual({
            roomId: "room-1",
            userId: "user-2",
            actorId: "staff-1",
            reason: "Blocked from DJ queue by room staff",
        });
    });
});

import { beforeEach, describe, expect, it, mock } from "bun:test";
import { ChatService } from "./ChatService";
import { RoomAccessError, type RoomAccessService } from "./RoomAccessService";
import type { ChatRepository } from "../ports/ChatRepository";
import type { RoomAccessContext } from "./RoomAccessService";

describe("ChatService", () => {
    let chatRepository: ChatRepository;
    let roomAccessService: Pick<RoomAccessService, "getContext" | "assertPermission">;
    let service: ChatService;

    beforeEach(() => {
        const accessContext: RoomAccessContext = {
            ownerId: "owner-1",
            queueLocked: false,
            isPrivate: false,
            role: "host",
            roomRole: { hasPermission: () => true } as any,
        };

        chatRepository = {
            getRoomOwnerId: mock(async () => "owner-1"),
            listRoomMessages: mock(async () => []),
            findMessage: mock(async () => ({ id: "message-1", roomId: "room-1", userId: "user-2" })),
            deleteMessage: mock(async () => { }),
            clearRoomMessages: mock(async () => { }),
        };

        roomAccessService = {
            getContext: mock(async () => accessContext),
            assertPermission: mock(async () => accessContext),
        };

        service = new ChatService(chatRepository, roomAccessService as RoomAccessService);
    });

    it("returns room owner and messages after validating room access", async () => {
        (chatRepository.listRoomMessages as ReturnType<typeof mock>).mockResolvedValueOnce([
            {
                id: "message-1",
                roomId: "room-1",
                userId: "user-2",
                username: "dj",
                avatar: "avatar-1",
                platformRole: null,
                role: null,
                content: "hello",
                timestamp: new Date(),
            },
        ]);

        const result = await service.getMessages("user-1", "room-1", 50, 0);

        expect(result.ownerId).toBe("owner-1");
        expect(result.messages).toHaveLength(1);
        expect((roomAccessService.getContext as ReturnType<typeof mock>).mock.calls[0]).toEqual(["user-1", "room-1"]);
    });

    it("requires moderation permission when deleting someone else's message", async () => {
        await service.deleteMessage("user-1", "room-1", "message-1");

        expect((roomAccessService.assertPermission as ReturnType<typeof mock>).mock.calls[0]).toEqual([
            "user-1",
            "room-1",
            "clear_chat",
        ]);
        expect((chatRepository.deleteMessage as ReturnType<typeof mock>).mock.calls[0]).toEqual(["room-1", "message-1"]);
    });

    it("does not require moderation permission when deleting own message", async () => {
        (chatRepository.findMessage as ReturnType<typeof mock>).mockResolvedValueOnce({
            id: "message-1",
            roomId: "room-1",
            userId: "user-1",
        });

        await service.deleteMessage("user-1", "room-1", "message-1");

        expect((roomAccessService.assertPermission as ReturnType<typeof mock>).mock.calls).toHaveLength(0);
    });

    it("propagates room access errors when clearing the chat", async () => {
        (roomAccessService.assertPermission as ReturnType<typeof mock>).mockRejectedValueOnce(
            new RoomAccessError("forbidden", 403)
        );

        await expect(service.clearChat("user-1", "room-1")).rejects.toThrow("forbidden");
    });
});

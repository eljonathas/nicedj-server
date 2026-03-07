import { beforeEach, describe, expect, it, mock } from "bun:test";
import {
    ApplicationError,
    ConflictError,
    NotFoundError,
} from "../errors/ApplicationError";
import type { SocialRepository } from "../ports/SocialRepository";
import { SocialService } from "./SocialService";

describe("SocialService", () => {
    let repository: SocialRepository;
    let service: SocialService;

    beforeEach(() => {
        repository = {
            isFollowing: mock(async () => false),
            createFollow: mock(async () => {}),
            deleteFollow: mock(async () => {}),
            listFollowers: mock(async () => []),
            listFollowing: mock(async () => []),
            findFriendshipBetween: mock(async () => null),
            createFriendRequest: mock(async () => {}),
            findIncomingRequest: mock(async () => null),
            saveFriendship: mock(async () => {}),
            findFriendshipForUser: mock(async () => null),
            deleteFriendship: mock(async () => {}),
            listAcceptedFriendships: mock(async () => []),
            listUsersByIds: mock(async () => []),
            listPendingRequests: mock(async () => []),
        };

        service = new SocialService(repository);
    });

    it("prevents following yourself", async () => {
        await expect(service.follow("user-1", "user-1")).rejects.toThrow(
            ApplicationError,
        );
    });

    it("prevents duplicated follows", async () => {
        (
            repository.isFollowing as ReturnType<typeof mock>
        ).mockResolvedValueOnce(true);
        await expect(service.follow("user-1", "user-2")).rejects.toThrow(
            ConflictError,
        );
    });

    it("creates a pending friend request when none exists", async () => {
        const result = await service.sendFriendRequest("user-1", "user-2");

        expect(result.status).toBe("pending");
        expect(
            (repository.createFriendRequest as ReturnType<typeof mock>).mock
                .calls,
        ).toHaveLength(1);
    });

    it("accepts a pending friend request", async () => {
        (
            repository.findIncomingRequest as ReturnType<typeof mock>
        ).mockResolvedValueOnce({
            id: "friendship-1",
            requesterId: "user-2",
            receiverId: "user-1",
            status: "pending",
            createdAt: new Date(),
            updatedAt: new Date(),
        });

        await service.acceptFriendRequest("user-1", "friendship-1");

        const saved = (repository.saveFriendship as ReturnType<typeof mock>)
            .mock.calls[0]?.[0];
        expect(saved?.status).toBe("accepted");
    });

    it("returns not found when removing an unrelated friendship", async () => {
        await expect(
            service.removeFriend("user-1", "friendship-1"),
        ).rejects.toThrow(NotFoundError);
    });
});

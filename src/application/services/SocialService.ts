import {
    ApplicationError,
    ConflictError,
    NotFoundError,
} from "../errors/ApplicationError";
import type {
    FriendshipRecord,
    SocialRepository,
} from "../ports/SocialRepository";

export class SocialService {
    constructor(private readonly socialRepository: SocialRepository) {}

    async follow(followerId: string, followeeId: string) {
        if (followerId === followeeId) {
            throw new ApplicationError("Cannot follow yourself");
        }

        if (await this.socialRepository.isFollowing(followerId, followeeId)) {
            throw new ConflictError("Already following");
        }

        await this.socialRepository.createFollow({ followerId, followeeId });
    }

    unfollow(followerId: string, followeeId: string) {
        return this.socialRepository.deleteFollow(followerId, followeeId);
    }

    getFollowers(userId: string) {
        return this.socialRepository.listFollowers(userId);
    }

    getFollowing(userId: string) {
        return this.socialRepository.listFollowing(userId);
    }

    async sendFriendRequest(requesterId: string, receiverId: string) {
        if (requesterId === receiverId) {
            throw new ApplicationError(
                "Cannot send a friend request to yourself",
            );
        }

        if (
            await this.socialRepository.findFriendshipBetween(
                requesterId,
                receiverId,
            )
        ) {
            throw new ConflictError("Friendship already exists");
        }

        const id = crypto.randomUUID();
        await this.socialRepository.createFriendRequest({
            id,
            requesterId,
            receiverId,
        });

        return { id, status: "pending" as const };
    }

    async acceptFriendRequest(userId: string, requestId: string) {
        const request = await this.socialRepository.findIncomingRequest(
            requestId,
            userId,
        );
        const friendship = this.requirePendingRequest(request);

        await this.socialRepository.saveFriendship({
            ...friendship,
            status: "accepted",
            updatedAt: new Date(),
        });
    }

    async rejectFriendRequest(userId: string, requestId: string) {
        const request = await this.socialRepository.findIncomingRequest(
            requestId,
            userId,
        );
        if (!request) {
            throw new NotFoundError("Request not found");
        }

        await this.socialRepository.saveFriendship({
            ...request,
            status: "rejected",
            updatedAt: new Date(),
        });
    }

    async removeFriend(userId: string, friendshipId: string) {
        const friendship = await this.socialRepository.findFriendshipForUser(
            friendshipId,
            userId,
        );
        if (!friendship) {
            throw new NotFoundError("Friendship not found");
        }

        await this.socialRepository.deleteFriendship(friendshipId);
    }

    async listFriends(userId: string) {
        const friendships =
            await this.socialRepository.listAcceptedFriendships(userId);
        const friendIds = friendships.map((friendship) =>
            friendship.requesterId === userId
                ? friendship.receiverId
                : friendship.requesterId,
        );

        if (friendIds.length === 0) {
            return [];
        }

        const friends = await this.socialRepository.listUsersByIds(friendIds);
        return friends.map((friend) => ({
            ...friend,
            friendshipId: friendships.find(
                (friendship) =>
                    friendship.requesterId === friend.id ||
                    friendship.receiverId === friend.id,
            )?.id,
        }));
    }

    listPendingRequests(userId: string) {
        return this.socialRepository.listPendingRequests(userId);
    }

    private requirePendingRequest(request: FriendshipRecord | null) {
        if (!request) {
            throw new NotFoundError("Request not found");
        }

        if (request.status !== "pending") {
            throw new ApplicationError("Request is not pending");
        }

        return request;
    }
}

export type SocialListEntry = {
    id: string;
    username: string;
    avatar: string | null;
    createdAt?: Date;
    followerId?: string;
    followeeId?: string;
    requesterId?: string;
    friendshipId?: string;
};

export type FriendshipRecord = {
    id: string;
    requesterId: string;
    receiverId: string;
    status: "pending" | "accepted" | "rejected";
    createdAt: Date;
    updatedAt: Date;
};

export interface SocialRepository {
    isFollowing(followerId: string, followeeId: string): Promise<boolean>;
    createFollow(input: {
        followerId: string;
        followeeId: string;
    }): Promise<void>;
    deleteFollow(followerId: string, followeeId: string): Promise<void>;
    listFollowers(userId: string): Promise<SocialListEntry[]>;
    listFollowing(userId: string): Promise<SocialListEntry[]>;
    findFriendshipBetween(
        userId: string,
        otherUserId: string,
    ): Promise<FriendshipRecord | null>;
    createFriendRequest(input: {
        id: string;
        requesterId: string;
        receiverId: string;
    }): Promise<void>;
    findIncomingRequest(
        requestId: string,
        receiverId: string,
    ): Promise<FriendshipRecord | null>;
    saveFriendship(friendship: FriendshipRecord): Promise<void>;
    findFriendshipForUser(
        friendshipId: string,
        userId: string,
    ): Promise<FriendshipRecord | null>;
    deleteFriendship(friendshipId: string): Promise<void>;
    listAcceptedFriendships(userId: string): Promise<FriendshipRecord[]>;
    listUsersByIds(
        userIds: string[],
    ): Promise<Array<{ id: string; username: string; avatar: string | null }>>;
    listPendingRequests(userId: string): Promise<SocialListEntry[]>;
}

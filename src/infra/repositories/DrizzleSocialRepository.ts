import { and, eq, inArray, or } from "drizzle-orm";
import type { FriendshipRecord, SocialRepository } from "../../application/ports/SocialRepository";
import { db } from "../db";
import { fansTable, friendshipsTable, usersTable } from "../db/schema";

export class DrizzleSocialRepository implements SocialRepository {
    async isFollowing(followerId: string, followeeId: string) {
        const existing = await db
            .select({ id: fansTable.id })
            .from(fansTable)
            .where(and(eq(fansTable.followerId, followerId), eq(fansTable.followeeId, followeeId)));

        return Boolean(existing[0]);
    }

    async createFollow(input: { followerId: string; followeeId: string }) {
        await db.insert(fansTable).values({
            id: crypto.randomUUID(),
            followerId: input.followerId,
            followeeId: input.followeeId,
        });
    }

    async deleteFollow(followerId: string, followeeId: string) {
        await db
            .delete(fansTable)
            .where(and(eq(fansTable.followerId, followerId), eq(fansTable.followeeId, followeeId)));
    }

    listFollowers(userId: string) {
        return db
            .select({
                id: fansTable.id,
                followerId: fansTable.followerId,
                username: usersTable.username,
                avatar: usersTable.avatar,
                createdAt: fansTable.createdAt,
            })
            .from(fansTable)
            .innerJoin(usersTable, eq(fansTable.followerId, usersTable.id))
            .where(eq(fansTable.followeeId, userId));
    }

    listFollowing(userId: string) {
        return db
            .select({
                id: fansTable.id,
                followeeId: fansTable.followeeId,
                username: usersTable.username,
                avatar: usersTable.avatar,
                createdAt: fansTable.createdAt,
            })
            .from(fansTable)
            .innerJoin(usersTable, eq(fansTable.followeeId, usersTable.id))
            .where(eq(fansTable.followerId, userId));
    }

    async findFriendshipBetween(userId: string, otherUserId: string) {
        const friendship = await db
            .select()
            .from(friendshipsTable)
            .where(
                or(
                    and(eq(friendshipsTable.requesterId, userId), eq(friendshipsTable.receiverId, otherUserId)),
                    and(eq(friendshipsTable.requesterId, otherUserId), eq(friendshipsTable.receiverId, userId))
                )
            );

        return (friendship[0] as FriendshipRecord | undefined) ?? null;
    }

    createFriendRequest(input: { id: string; requesterId: string; receiverId: string }) {
        return db.insert(friendshipsTable).values({
            id: input.id,
            requesterId: input.requesterId,
            receiverId: input.receiverId,
            status: "pending",
        }).then(() => { });
    }

    async findIncomingRequest(requestId: string, receiverId: string) {
        const request = await db
            .select()
            .from(friendshipsTable)
            .where(and(eq(friendshipsTable.id, requestId), eq(friendshipsTable.receiverId, receiverId)));

        return (request[0] as FriendshipRecord | undefined) ?? null;
    }

    async saveFriendship(friendship: FriendshipRecord) {
        await db
            .update(friendshipsTable)
            .set({
                status: friendship.status,
                updatedAt: friendship.updatedAt,
            })
            .where(eq(friendshipsTable.id, friendship.id));
    }

    async findFriendshipForUser(friendshipId: string, userId: string) {
        const friendship = await db
            .select()
            .from(friendshipsTable)
            .where(
                and(
                    eq(friendshipsTable.id, friendshipId),
                    or(
                        eq(friendshipsTable.requesterId, userId),
                        eq(friendshipsTable.receiverId, userId)
                    )
                )
            );

        return (friendship[0] as FriendshipRecord | undefined) ?? null;
    }

    deleteFriendship(friendshipId: string) {
        return db.delete(friendshipsTable).where(eq(friendshipsTable.id, friendshipId)).then(() => { });
    }

    listAcceptedFriendships(userId: string) {
        return db
            .select()
            .from(friendshipsTable)
            .where(
                and(
                    eq(friendshipsTable.status, "accepted"),
                    or(
                        eq(friendshipsTable.requesterId, userId),
                        eq(friendshipsTable.receiverId, userId)
                    )
                )
            ) as Promise<FriendshipRecord[]>;
    }

    async listUsersByIds(userIds: string[]) {
        if (userIds.length === 0) {
            return [];
        }

        return db
            .select({
                id: usersTable.id,
                username: usersTable.username,
                avatar: usersTable.avatar,
            })
            .from(usersTable)
            .where(inArray(usersTable.id, userIds));
    }

    listPendingRequests(userId: string) {
        return db
            .select({
                id: friendshipsTable.id,
                requesterId: friendshipsTable.requesterId,
                username: usersTable.username,
                avatar: usersTable.avatar,
                createdAt: friendshipsTable.createdAt,
            })
            .from(friendshipsTable)
            .innerJoin(usersTable, eq(friendshipsTable.requesterId, usersTable.id))
            .where(
                and(
                    eq(friendshipsTable.receiverId, userId),
                    eq(friendshipsTable.status, "pending")
                )
            );
    }
}

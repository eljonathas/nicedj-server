import type { Context } from "hono";
import { db } from "../../../infra/db";
import { fansTable, friendshipsTable, usersTable } from "../../../infra/db/schema";
import { eq, and, or } from "drizzle-orm";
import { presentUserAvatarList } from "../../shared/avatarPresenter";

export class SocialController {
    async follow(c: Context) {
        const followerId = c.get("userId") as string;
        const followeeId = c.req.param("userId") || "";

        if (followerId === followeeId) {
            return c.json({ error: "Cannot follow yourself" }, 400);
        }

        const existing = await db
            .select()
            .from(fansTable)
            .where(and(eq(fansTable.followerId, followerId), eq(fansTable.followeeId, followeeId)));

        if (existing.length > 0) {
            return c.json({ error: "Already following" }, 409);
        }

        await db.insert(fansTable).values({
            id: crypto.randomUUID(),
            followerId,
            followeeId,
        });

        return c.json({ success: true }, 201);
    }

    async unfollow(c: Context) {
        const followerId = c.get("userId") as string;
        const followeeId = c.req.param("userId") || "";

        await db
            .delete(fansTable)
            .where(and(eq(fansTable.followerId, followerId), eq(fansTable.followeeId, followeeId)));

        return c.json({ success: true });
    }

    async getFollowers(c: Context) {
        const userId = c.get("userId") as string;

        const followers = await db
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

        return c.json(await presentUserAvatarList(followers));
    }

    async getFollowing(c: Context) {
        const userId = c.get("userId") as string;

        const following = await db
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

        return c.json(await presentUserAvatarList(following));
    }

    async sendFriendRequest(c: Context) {
        const requesterId = c.get("userId") as string;
        const receiverId = c.req.param("userId") || "";

        if (requesterId === receiverId) {
            return c.json({ error: "Cannot send a friend request to yourself" }, 400);
        }

        const existing = await db
            .select()
            .from(friendshipsTable)
            .where(
                or(
                    and(eq(friendshipsTable.requesterId, requesterId), eq(friendshipsTable.receiverId, receiverId)),
                    and(eq(friendshipsTable.requesterId, receiverId), eq(friendshipsTable.receiverId, requesterId))
                )
            );

        if (existing.length > 0) {
            return c.json({ error: "Friendship already exists" }, 409);
        }

        const id = crypto.randomUUID();
        await db.insert(friendshipsTable).values({
            id,
            requesterId,
            receiverId,
            status: "pending",
        });

        return c.json({ id, status: "pending" }, 201);
    }

    async acceptFriendRequest(c: Context) {
        const userId = c.get("userId") as string;
        const requestId = c.req.param("requestId") || "";

        const requests = await db
            .select()
            .from(friendshipsTable)
            .where(and(eq(friendshipsTable.id, requestId), eq(friendshipsTable.receiverId, userId)));

        const request = requests[0];
        if (!request) {
            return c.json({ error: "Request not found" }, 404);
        }

        if (request.status !== "pending") {
            return c.json({ error: "Request is not pending" }, 400);
        }

        await db
            .update(friendshipsTable)
            .set({ status: "accepted", updatedAt: new Date() })
            .where(eq(friendshipsTable.id, requestId));

        return c.json({ success: true });
    }

    async rejectFriendRequest(c: Context) {
        const userId = c.get("userId") as string;
        const requestId = c.req.param("requestId") || "";

        const requests = await db
            .select()
            .from(friendshipsTable)
            .where(and(eq(friendshipsTable.id, requestId), eq(friendshipsTable.receiverId, userId)));

        if (requests.length === 0) {
            return c.json({ error: "Request not found" }, 404);
        }

        await db
            .update(friendshipsTable)
            .set({ status: "rejected", updatedAt: new Date() })
            .where(eq(friendshipsTable.id, requestId));

        return c.json({ success: true });
    }

    async removeFriend(c: Context) {
        const userId = c.get("userId") as string;
        const friendshipId = c.req.param("friendshipId") || "";

        const friendship = await db
            .select({ id: friendshipsTable.id })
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

        if (!friendship[0]) {
            return c.json({ error: "Friendship not found" }, 404);
        }

        await db.delete(friendshipsTable)
            .where(
                and(
                    eq(friendshipsTable.id, friendshipId),
                    or(
                        eq(friendshipsTable.requesterId, userId),
                        eq(friendshipsTable.receiverId, userId)
                    )
                )
            );

        return c.json({ success: true });
    }

    async listFriends(c: Context) {
        const userId = c.get("userId") as string;

        const friendships = await db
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
            );

        const friendIds = friendships.map((f) =>
            f.requesterId === userId ? f.receiverId : f.requesterId
        );

        if (friendIds.length === 0) return c.json([]);

        const friends = await db
            .select({ id: usersTable.id, username: usersTable.username, avatar: usersTable.avatar })
            .from(usersTable)
            .where(or(...friendIds.map((id) => eq(usersTable.id, id))));

        return c.json(
            await presentUserAvatarList(
                friends.map((f) => ({
                    ...f,
                    friendshipId: friendships.find(
                        (fs) => fs.requesterId === f.id || fs.receiverId === f.id
                    )?.id,
                }))
            )
        );
    }

    async listPendingRequests(c: Context) {
        const userId = c.get("userId") as string;

        const pending = await db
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

        return c.json(await presentUserAvatarList(pending));
    }
}

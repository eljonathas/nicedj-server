import { Context } from "hono";
import { db } from "../../../infra/db";
import { usersTable, badgesTable, userBadgesTable, fansTable } from "../../../infra/db/schema";
import { eq, sql } from "drizzle-orm";
import { presentUserAvatar } from "../../shared/avatarPresenter";
import { normalizePlatformRoleName } from "../../../domain/entities/PlatformRole";

export class UserController {
    async getProfile(c: Context) {
        const userId = c.req.param("id");

        const users = await db
            .select({
                id: usersTable.id,
                username: usersTable.username,
                avatar: usersTable.avatar,
                platformRole: usersTable.platformRole,
                level: usersTable.level,
                xp: usersTable.xp,
                createdAt: usersTable.createdAt,
            })
            .from(usersTable)
            .where(eq(usersTable.id, userId));

        if (users.length === 0) {
            return c.json({ error: "User not found" }, 404);
        }

        const fanCount = await db
            .select({ count: sql<number>`count(*)` })
            .from(fansTable)
            .where(eq(fansTable.followeeId, userId));

        const badges = await db
            .select({
                id: badgesTable.id,
                name: badgesTable.name,
                description: badgesTable.description,
                imageUrl: badgesTable.imageUrl,
                awardedAt: userBadgesTable.awardedAt,
            })
            .from(userBadgesTable)
            .innerJoin(badgesTable, eq(userBadgesTable.badgeId, badgesTable.id))
            .where(eq(userBadgesTable.userId, userId));

        return c.json({
            ...(await presentUserAvatar(users[0])),
            platformRole: normalizePlatformRoleName(users[0]?.platformRole),
            fanCount: Number(fanCount[0]?.count ?? 0),
            badges,
        });
    }

    async getUserBadges(c: Context) {
        const userId = c.req.param("id");

        const badges = await db
            .select({
                id: badgesTable.id,
                name: badgesTable.name,
                description: badgesTable.description,
                imageUrl: badgesTable.imageUrl,
                awardedAt: userBadgesTable.awardedAt,
            })
            .from(userBadgesTable)
            .innerJoin(badgesTable, eq(userBadgesTable.badgeId, badgesTable.id))
            .where(eq(userBadgesTable.userId, userId));

        return c.json(badges);
    }

    async listAllBadges(c: Context) {
        const badges = await db.select().from(badgesTable);
        return c.json(badges);
    }
}

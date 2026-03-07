import { eq, sql } from "drizzle-orm";
import type { UserProfileRepository } from "../../application/ports/UserProfileRepository";
import { db } from "../db";
import { badgesTable, fansTable, userBadgesTable, usersTable } from "../db/schema";

export class DrizzleUserProfileRepository implements UserProfileRepository {
    async findProfileById(userId: string) {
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

        return users[0] ?? null;
    }

    async countFans(userId: string) {
        const result = await db
            .select({ count: sql<number>`count(*)` })
            .from(fansTable)
            .where(eq(fansTable.followeeId, userId));

        return Number(result[0]?.count ?? 0);
    }

    listUserBadges(userId: string) {
        return db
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
    }

    listAllBadges() {
        return db.select({
            id: badgesTable.id,
            name: badgesTable.name,
            description: badgesTable.description,
            imageUrl: badgesTable.imageUrl,
        }).from(badgesTable);
    }
}

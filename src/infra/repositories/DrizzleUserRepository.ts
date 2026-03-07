import type { IUserRepository } from "../../domain/repositories/IUserRepository";
import { DEFAULT_AVATAR_ID, User } from "../../domain/entities/User";
import { db } from "../db";
import { usersTable } from "../db/schema";
import { eq } from "drizzle-orm";

export class DrizzleUserRepository implements IUserRepository {
    async findById(id: string): Promise<User | null> {
        const records = await db.select().from(usersTable).where(eq(usersTable.id, id));
        if (records.length === 0) return null;
        return this.mapToDomain(records[0]!);
    }

    async findByEmail(email: string): Promise<User | null> {
        const records = await db.select().from(usersTable).where(eq(usersTable.email, email));
        if (records.length === 0) return null;
        return this.mapToDomain(records[0]!);
    }

    async findByUsername(username: string): Promise<User | null> {
        const records = await db.select().from(usersTable).where(eq(usersTable.username, username));
        if (records.length === 0) return null;
        return this.mapToDomain(records[0]!);
    }

    async save(user: User): Promise<void> {
        await db.insert(usersTable).values({
            id: user.id,
            username: user.username,
            email: user.email,
            passwordHash: user.passwordHash,
            avatar: user.avatar ?? DEFAULT_AVATAR_ID,
            platformRole: user.platformRole,
            level: user.level,
            xp: user.xp,
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
        });
    }

    async update(user: User): Promise<void> {
        await db.update(usersTable).set({
            username: user.username,
            email: user.email,
            avatar: user.avatar ?? DEFAULT_AVATAR_ID,
            platformRole: user.platformRole,
            level: user.level,
            xp: user.xp,
            updatedAt: new Date(),
        }).where(eq(usersTable.id, user.id));
    }

    private mapToDomain(record: typeof usersTable.$inferSelect): User {
        return new User({
            id: record.id,
            username: record.username,
            email: record.email,
            passwordHash: record.passwordHash,
            avatar: record.avatar ?? DEFAULT_AVATAR_ID,
            platformRole: record.platformRole,
            level: record.level,
            xp: record.xp,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
        });
    }
}

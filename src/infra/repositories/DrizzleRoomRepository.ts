import { IRoomRepository } from "../../domain/repositories/IRoomRepository";
import { Room } from "../../domain/entities/Room";
import { db } from "../db";
import { roomsTable, usersTable } from "../db/schema";
import { eq, inArray } from "drizzle-orm";

export class DrizzleRoomRepository implements IRoomRepository {
    async findById(id: string): Promise<Room | null> {
        const records = await db.select().from(roomsTable).where(eq(roomsTable.id, id));
        if (records.length === 0) return null;
        const rec = records[0];

        return new Room({
            id: rec.id,
            name: rec.name,
            slug: rec.slug,
            description: rec.description,
            ownerId: rec.ownerId,
            capacity: rec.capacity,
            isPrivate: rec.isPrivate,
            userIds: new Set<string>(), // We'll handle this dynamically for now
            createdAt: rec.createdAt,
            updatedAt: rec.updatedAt,
        });
    }

    async findBySlug(slug: string): Promise<Room | null> {
        const records = await db.select().from(roomsTable).where(eq(roomsTable.slug, slug));
        if (records.length === 0) return null;
        const rec = records[0];

        return new Room({
            id: rec.id,
            name: rec.name,
            slug: rec.slug,
            description: rec.description,
            ownerId: rec.ownerId,
            capacity: rec.capacity,
            isPrivate: rec.isPrivate,
            userIds: new Set<string>(),
            createdAt: rec.createdAt,
            updatedAt: rec.updatedAt,
        });
    }

    async findAll(limit: number = 20, offset: number = 0): Promise<Room[]> {
        const records = await db.select().from(roomsTable).limit(limit).offset(offset);

        return records.map(rec => new Room({
            id: rec.id,
            name: rec.name,
            slug: rec.slug,
            description: rec.description,
            ownerId: rec.ownerId,
            capacity: rec.capacity,
            isPrivate: rec.isPrivate,
            userIds: new Set<string>(),
            createdAt: rec.createdAt,
            updatedAt: rec.updatedAt,
        }));
    }

    async save(room: Room): Promise<void> {
        await db.insert(roomsTable).values({
            id: room.id,
            name: room.name,
            slug: room.slug,
            description: room.description,
            ownerId: room.ownerId,
            capacity: room.capacity,
            isPrivate: room.isPrivate,
            createdAt: room.createdAt,
            updatedAt: room.updatedAt,
        });
    }

    async update(room: Room): Promise<void> {
        await db.update(roomsTable).set({
            name: room.name,
            slug: room.slug,
            description: room.description,
            ownerId: room.ownerId,
            capacity: room.capacity,
            isPrivate: room.isPrivate,
            updatedAt: new Date(),
        }).where(eq(roomsTable.id, room.id));
    }

    async delete(id: string): Promise<void> {
        await db.delete(roomsTable).where(eq(roomsTable.id, id));
    }
}

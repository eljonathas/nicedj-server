import { Room } from "../entities/Room";

export interface IRoomRepository {
    findById(id: string): Promise<Room | null>;
    findBySlug(slug: string): Promise<Room | null>;
    findAll(limit?: number, offset?: number): Promise<Room[]>;
    save(room: Room): Promise<void>;
    update(room: Room): Promise<void>;
    delete(id: string): Promise<void>;
}

export type RoomSummary = {
    id: string;
    name: string;
    slug: string;
    description: string;
    ownerId: string;
    ownerUsername: string | null;
    capacity: number;
    isPrivate: boolean;
    queueLocked: boolean;
};

export interface RoomQueryRepository {
    listVisibleRooms(userId?: string | null): Promise<RoomSummary[]>;
    findVisibleRoomBySlug(
        slug: string,
        userId?: string | null,
    ): Promise<RoomSummary | null>;
}

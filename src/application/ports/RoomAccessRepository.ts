export type RoomAccessRecord = {
    id: string;
    ownerId: string;
    queueLocked: boolean;
    isPrivate: boolean;
};

export interface RoomAccessRepository {
    findRoomById(roomId: string): Promise<RoomAccessRecord | null>;
    findAssignedRole(userId: string, roomId: string): Promise<string | null>;
    hasActiveBan(userId: string, roomId: string, now: Date): Promise<boolean>;
    hasQueueRestriction(userId: string, roomId: string): Promise<boolean>;
    assignRole(input: {
        userId: string;
        roomId: string;
        role: string;
    }): Promise<void>;
}

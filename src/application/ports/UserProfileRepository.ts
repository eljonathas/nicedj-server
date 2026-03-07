export type UserBadgeRecord = {
    id: string;
    name: string;
    description: string;
    imageUrl: string;
    awardedAt?: Date;
};

export type UserProfileRecord = {
    id: string;
    username: string;
    avatar: string | null;
    platformRole: string | null;
    level: number;
    xp: number;
    createdAt: Date;
};

export interface UserProfileRepository {
    findProfileById(userId: string): Promise<UserProfileRecord | null>;
    countFans(userId: string): Promise<number>;
    listUserBadges(userId: string): Promise<UserBadgeRecord[]>;
    listAllBadges(): Promise<UserBadgeRecord[]>;
}

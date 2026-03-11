export type AuthSessionRecord = {
    id: string;
    userId: string;
    username: string;
    tokenHash: string;
    csrfTokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    expiresAt: Date;
    revokedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    lastUsedAt: Date;
};

export interface AuthSessionRepository {
    create(input: AuthSessionRecord): Promise<void>;
    findById(id: string): Promise<AuthSessionRecord | null>;
    revoke(id: string, revokedAt: Date): Promise<void>;
}


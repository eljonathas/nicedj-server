import type {
    AuthSessionRecord,
    AuthSessionRepository,
} from "../ports/AuthSessionRepository";
import {
    buildSessionToken,
    getSessionExpiry,
    hashToken,
    parseSessionToken,
    safeEqual,
    createOpaqueToken,
} from "../../infra/auth/authSession";

const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type AuthenticatedSession = Pick<
    AuthSessionRecord,
    "id" | "userId" | "username" | "csrfTokenHash" | "expiresAt"
>;

export class AuthSessionService {
    constructor(
        private readonly repository: AuthSessionRepository,
        private readonly sessionTtlMs = DEFAULT_SESSION_TTL_MS,
    ) {}

    async createSession(input: {
        userId: string;
        username: string;
        userAgent?: string | null;
        ipAddress?: string | null;
        now?: Date;
    }) {
        const now = input.now ?? new Date();
        const sessionId = crypto.randomUUID();
        const sessionSecret = createOpaqueToken();
        const csrfToken = createOpaqueToken();
        const expiresAt = getSessionExpiry(now, this.sessionTtlMs);

        await this.repository.create({
            id: sessionId,
            userId: input.userId,
            username: input.username,
            tokenHash: hashToken(sessionSecret),
            csrfTokenHash: hashToken(csrfToken),
            userAgent: input.userAgent?.trim() || null,
            ipAddress: input.ipAddress?.trim() || null,
            expiresAt,
            revokedAt: null,
            createdAt: now,
            updatedAt: now,
            lastUsedAt: now,
        });

        return {
            session: {
                id: sessionId,
                userId: input.userId,
                username: input.username,
                csrfTokenHash: hashToken(csrfToken),
                expiresAt,
            } satisfies AuthenticatedSession,
            sessionToken: buildSessionToken(sessionId, sessionSecret),
            csrfToken,
            expiresAt,
        };
    }

    async authenticate(
        sessionToken: string,
        now = new Date(),
    ): Promise<AuthenticatedSession | null> {
        const parsed = parseSessionToken(sessionToken);
        if (!parsed) {
            return null;
        }

        const session = await this.repository.findById(parsed.sessionId);
        if (!session) {
            return null;
        }

        if (session.revokedAt || session.expiresAt.getTime() <= now.getTime()) {
            if (!session.revokedAt) {
                await this.repository.revoke(session.id, now);
            }
            return null;
        }

        const secretHash = hashToken(parsed.secret);
        if (!safeEqual(session.tokenHash, secretHash)) {
            return null;
        }

        return {
            id: session.id,
            userId: session.userId,
            username: session.username,
            csrfTokenHash: session.csrfTokenHash,
            expiresAt: session.expiresAt,
        };
    }

    verifyCsrf(session: AuthenticatedSession, csrfToken: string | null | undefined) {
        if (!csrfToken?.trim()) {
            return false;
        }

        return safeEqual(session.csrfTokenHash, hashToken(csrfToken.trim()));
    }

    async revokeSession(sessionId: string, revokedAt = new Date()) {
        await this.repository.revoke(sessionId, revokedAt);
    }
}


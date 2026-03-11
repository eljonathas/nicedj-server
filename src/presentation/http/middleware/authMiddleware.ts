import type { Context, Next } from "hono";
import type {
    AuthSessionService,
    AuthenticatedSession,
} from "../../../application/services/AuthSessionService";
import { readSessionTokenFromContext } from "../../../infra/auth/authSession";
import { getAuthSessionService } from "../../../infra/auth/authSessionRuntime";

export type AuthenticatedRequestUser = {
    sessionId: string;
    userId: string;
    username: string;
};

function applyAuthenticatedSession(c: Context, session: AuthenticatedSession) {
    c.set("sessionId", session.id);
    c.set("userId", session.userId);
    c.set("username", session.username);
    c.set("authSession", session);

    return {
        sessionId: session.id,
        userId: session.userId,
        username: session.username,
    };
}

export async function resolveAuthenticatedUser(
    c: Context,
    authSessionService: AuthSessionService = getAuthSessionService(),
): Promise<AuthenticatedRequestUser | null> {
    const existingSessionId = c.get("sessionId") as string | undefined;
    const existingUserId = c.get("userId") as string | undefined;
    const existingUsername = c.get("username") as string | undefined;

    if (existingSessionId && existingUserId && existingUsername) {
        return {
            sessionId: existingSessionId,
            userId: existingUserId,
            username: existingUsername,
        };
    }

    const sessionToken = readSessionTokenFromContext(c);
    if (!sessionToken) {
        return null;
    }

    const session = await authSessionService.authenticate(sessionToken);
    if (!session) {
        return null;
    }

    return applyAuthenticatedSession(c, session);
}

export function createAuthMiddleware(authSessionService: AuthSessionService) {
    return async function authMiddleware(c: Context, next: Next) {
        if (!readSessionTokenFromContext(c)) {
            return c.json({ error: "Missing or invalid session" }, 401);
        }

        const user = await resolveAuthenticatedUser(c, authSessionService);
        if (!user) {
            return c.json({ error: "Invalid or expired session" }, 401);
        }

        await next();
    };
}

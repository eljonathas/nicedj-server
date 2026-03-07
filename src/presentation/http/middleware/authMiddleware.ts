import type { Context, Next } from "hono";
import { JwtService } from "../../../infra/auth/JwtService";

const jwtService = new JwtService();

export type AuthenticatedRequestUser = {
    userId: string;
    username: string;
};

function parseBearerToken(authHeader: string | undefined) {
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return null;
    }

    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
}

function applyAuthenticatedUser(c: Context, user: AuthenticatedRequestUser) {
    c.set("userId", user.userId);
    c.set("username", user.username);
    return user;
}

export async function resolveAuthenticatedUser(c: Context): Promise<AuthenticatedRequestUser | null> {
    const existingUserId = c.get("userId") as string | undefined;
    const existingUsername = c.get("username") as string | undefined;

    if (existingUserId && existingUsername) {
        return {
            userId: existingUserId,
            username: existingUsername,
        };
    }

    const token = parseBearerToken(c.req.header("Authorization"));
    if (!token) {
        return null;
    }

    try {
        const payload = await jwtService.verifyToken(token);
        return applyAuthenticatedUser(c, {
            userId: payload.userId,
            username: payload.username,
        });
    } catch {
        return null;
    }
}

export async function authMiddleware(c: Context, next: Next) {
    if (!parseBearerToken(c.req.header("Authorization"))) {
        return c.json({ error: "Missing or invalid authorization header" }, 401);
    }

    const user = await resolveAuthenticatedUser(c);
    if (!user) {
        return c.json({ error: "Invalid or expired token" }, 401);
    }

    await next();
}

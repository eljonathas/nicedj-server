import { Context, Next } from "hono";
import { JwtService } from "../../../infra/auth/JwtService";

const jwtService = new JwtService();

export async function authMiddleware(c: Context, next: Next) {
    const authHeader = c.req.header("Authorization");

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return c.json({ error: "Missing or invalid authorization header" }, 401);
    }

    const token = authHeader.slice(7);

    try {
        const payload = await jwtService.verifyToken(token);
        c.set("userId", payload.userId);
        c.set("username", payload.username);
        await next();
    } catch {
        return c.json({ error: "Invalid or expired token" }, 401);
    }
}

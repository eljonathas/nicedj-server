import type { Context, Next } from "hono";
import type { AuthSessionService } from "../../../application/services/AuthSessionService";
import { readCsrfTokenFromContext } from "../../../infra/auth/authSession";
import { isAllowedOrigin } from "../security/allowedOrigins";

export function createCsrfMiddleware(authSessionService: AuthSessionService) {
    return async function csrfMiddleware(c: Context, next: Next) {
        const origin = c.req.header("Origin");
        if (!isAllowedOrigin(origin)) {
            return c.json({ error: "Invalid origin" }, 403);
        }

        const csrfHeader = c.req.header("X-CSRF-Token")?.trim() ?? "";
        const csrfCookie = readCsrfTokenFromContext(c)?.trim() ?? "";
        const session = c.get("authSession") as
            | {
                  csrfTokenHash: string;
                  id: string;
                  userId: string;
                  username: string;
                  expiresAt: Date;
              }
            | undefined;

        if (
            !session ||
            !csrfHeader ||
            !csrfCookie ||
            csrfHeader !== csrfCookie ||
            !authSessionService.verifyCsrf(session, csrfHeader)
        ) {
            return c.json({ error: "Invalid CSRF token" }, 403);
        }

        await next();
    };
}


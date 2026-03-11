import { beforeEach, describe, expect, it, mock } from "bun:test";
import { Hono } from "hono";
import { AuthSessionService } from "../../../application/services/AuthSessionService";
import { hashToken } from "../../../infra/auth/authSession";
import { createAuthMiddleware } from "./authMiddleware";

describe("authMiddleware", () => {
    let app: Hono;
    let authSessionService: AuthSessionService;

    beforeEach(() => {
        authSessionService = new AuthSessionService({
            create: mock(async () => {}),
            findById: mock(async (id: string) =>
                id === "session-1"
                    ? {
                          id,
                          userId: "user-1",
                          username: "alice",
                          tokenHash: hashToken("abc"),
                          csrfTokenHash: hashToken("csrf-token"),
                          userAgent: null,
                          ipAddress: null,
                          expiresAt: new Date("2099-01-01T00:00:00.000Z"),
                          revokedAt: null,
                          createdAt: new Date("2026-01-01T00:00:00.000Z"),
                          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
                          lastUsedAt: new Date("2026-01-01T00:00:00.000Z"),
                      }
                    : null,
            ),
            revoke: mock(async () => {}),
        });

        app = new Hono();
        app.get("/private", createAuthMiddleware(authSessionService), (c) => {
            const context = c as any;
            return c.json({
                sessionId: context.get("sessionId"),
                userId: context.get("userId"),
                username: context.get("username"),
            });
        });
    });

    it("allows valid session cookies", async () => {
        const response = await app.request("http://localhost/private", {
            headers: {
                Cookie: "nicedj_session=session-1.abc",
            },
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            sessionId: "session-1",
            userId: "user-1",
            username: "alice",
        });
    });

    it("rejects requests without a session cookie", async () => {
        const response = await app.request("http://localhost/private");

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
            error: "Missing or invalid session",
        });
    });

    it("rejects invalid sessions", async () => {
        const response = await app.request("http://localhost/private", {
            headers: {
                Cookie: "nicedj_session=unknown.abc",
            },
        });

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
            error: "Invalid or expired session",
        });
    });
});

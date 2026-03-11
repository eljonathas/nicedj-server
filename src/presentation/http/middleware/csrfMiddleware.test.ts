import { beforeEach, describe, expect, it, mock } from "bun:test";
import { Hono } from "hono";
import { createCsrfMiddleware } from "./csrfMiddleware";

describe("csrfMiddleware", () => {
    let app: Hono;

    beforeEach(() => {
        app = new Hono();
        app.post(
            "/protected",
            (c, next) => {
                (c as any).set("authSession", {
                    id: "session-1",
                    userId: "user-1",
                    username: "alice",
                    csrfTokenHash:
                        "5fa51854166db59029bc527d62b2032e147f57a8f6d9e90df7f7c83d4feaf2b0",
                    expiresAt: new Date("2099-01-01T00:00:00.000Z"),
                });
                return next();
            },
            createCsrfMiddleware({
                verifyCsrf: mock(
                    (_session: unknown, token: string | null | undefined) =>
                        token === "csrf-token",
                ),
            } as any),
            (c) => c.json({ ok: true }),
        );
    });

    it("allows valid csrf requests from allowed origins", async () => {
        const response = await app.request("http://localhost/protected", {
            method: "POST",
            headers: {
                Origin: "http://localhost:3000",
                Cookie: "nicedj_csrf_token=csrf-token",
                "X-CSRF-Token": "csrf-token",
            },
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true });
    });

    it("rejects invalid origins", async () => {
        const response = await app.request("http://localhost/protected", {
            method: "POST",
            headers: {
                Origin: "https://attacker.example",
                Cookie: "nicedj_csrf_token=csrf-token",
                "X-CSRF-Token": "csrf-token",
            },
        });

        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: "Invalid origin" });
    });

    it("rejects invalid csrf tokens", async () => {
        const response = await app.request("http://localhost/protected", {
            method: "POST",
            headers: {
                Origin: "http://localhost:3000",
                Cookie: "nicedj_csrf_token=csrf-token",
                "X-CSRF-Token": "wrong-token",
            },
        });

        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: "Invalid CSRF token" });
    });
});

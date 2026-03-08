import { beforeEach, describe, expect, it } from "bun:test";
import { Hono } from "hono";
import {
    InMemoryRateLimiter,
    createRateLimitMiddleware,
} from "./rateLimitMiddleware";

describe("rateLimitMiddleware", () => {
    let app: Hono;

    beforeEach(() => {
        app = new Hono();
        app.use(
            "/limited",
            createRateLimitMiddleware({
                limiter: new InMemoryRateLimiter(),
                limit: 2,
                windowMs: 60_000,
                key: (c) => c.req.header("x-test-key") || "anonymous",
            }),
        );
        app.get("/limited", (c) => c.json({ ok: true }));
    });

    it("allows requests below the limit", async () => {
        const first = await app.request("http://localhost/limited", {
            headers: { "x-test-key": "ip-1" },
        });
        const second = await app.request("http://localhost/limited", {
            headers: { "x-test-key": "ip-1" },
        });

        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
    });

    it("returns 429 after the configured threshold", async () => {
        await app.request("http://localhost/limited", {
            headers: { "x-test-key": "ip-1" },
        });
        await app.request("http://localhost/limited", {
            headers: { "x-test-key": "ip-1" },
        });
        const blocked = await app.request("http://localhost/limited", {
            headers: { "x-test-key": "ip-1" },
        });

        expect(blocked.status).toBe(429);
        expect(await blocked.json()).toEqual({
            error: "Too many requests",
        });
    });
});

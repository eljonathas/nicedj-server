import type { Context, MiddlewareHandler } from "hono";

type RateLimitEntry = {
    count: number;
    resetAt: number;
};

export class InMemoryRateLimiter {
    private readonly entries = new Map<string, RateLimitEntry>();

    consume(key: string, limit: number, windowMs: number, now = Date.now()) {
        const existing = this.entries.get(key);
        if (!existing || existing.resetAt <= now) {
            this.entries.set(key, {
                count: 1,
                resetAt: now + windowMs,
            });
            return {
                allowed: true,
                retryAfterMs: 0,
            };
        }

        if (existing.count >= limit) {
            return {
                allowed: false,
                retryAfterMs: Math.max(0, existing.resetAt - now),
            };
        }

        existing.count += 1;
        return {
            allowed: true,
            retryAfterMs: 0,
        };
    }
}

type RateLimitConfig = {
    limiter: InMemoryRateLimiter;
    limit: number;
    windowMs: number;
    key: (c: Context) => string | Promise<string>;
    message?: string;
};

export function getClientIp(c: Context) {
    const forwardedFor = c.req.header("x-forwarded-for");
    if (forwardedFor) {
        return forwardedFor.split(",")[0]?.trim() || "anonymous";
    }

    return (
        c.req.header("cf-connecting-ip") ||
        c.req.header("x-real-ip") ||
        "anonymous"
    );
}

export function createRateLimitMiddleware(
    config: RateLimitConfig,
): MiddlewareHandler {
    return async (c, next) => {
        const key = await config.key(c);
        const result = config.limiter.consume(
            key,
            config.limit,
            config.windowMs,
        );

        if (!result.allowed) {
            c.header(
                "Retry-After",
                String(Math.max(1, Math.ceil(result.retryAfterMs / 1000))),
            );
            return c.json(
                { error: config.message || "Too many requests" },
                429,
            );
        }

        await next();
    };
}

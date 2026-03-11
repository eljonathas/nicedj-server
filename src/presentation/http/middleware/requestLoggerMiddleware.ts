import type { Context, Next } from "hono";
import { HTTPException } from "hono/http-exception";
import { logger } from "../../../infra/observability/logger";
import { getClientIp } from "./rateLimitMiddleware";

function resolveRequestId(c: Context) {
    const incomingRequestId = c.req.header("X-Request-Id")?.trim();
    return incomingRequestId || crypto.randomUUID();
}

export async function requestLoggerMiddleware(c: Context, next: Next) {
    const requestId = resolveRequestId(c);
    const startedAt = Date.now();

    c.set("requestId", requestId);

    try {
        await next();
    } catch (error) {
        logger.error("http.request.unhandled", {
            requestId,
            method: c.req.method,
            path: c.req.path,
            status: error instanceof HTTPException ? error.status : 500,
            durationMs: Date.now() - startedAt,
            ip: getClientIp(c),
            userId: (c.get("userId") as string | undefined) ?? null,
            error,
        });
        throw error;
    }

    c.header("X-Request-Id", requestId);

    const logFields = {
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Date.now() - startedAt,
        ip: getClientIp(c),
        userId: (c.get("userId") as string | undefined) ?? null,
    };

    if (c.res.status >= 500) {
        logger.error("http.request.completed", logFields);
        return;
    }

    if (c.res.status >= 400) {
        logger.warn("http.request.completed", logFields);
        return;
    }

    logger.info("http.request.completed", logFields);
}

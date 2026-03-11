import { createHash, randomBytes, timingSafeEqual } from "crypto";
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";

const SESSION_COOKIE_NAME = "nicedj_session";
const CSRF_COOKIE_NAME = "nicedj_csrf_token";
const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const DEFAULT_COOKIE_DOMAIN = "nicedj.jonathas.link";

type ParsedSessionToken = {
    sessionId: string;
    secret: string;
};

function readCookieValue(cookieHeader: string | null | undefined, name: string) {
    if (!cookieHeader) {
        return null;
    }

    const entries = cookieHeader.split(";");
    for (const entry of entries) {
        const separatorIndex = entry.indexOf("=");
        if (separatorIndex === -1) {
            continue;
        }

        const cookieName = entry.slice(0, separatorIndex).trim();
        if (cookieName !== name) {
            continue;
        }

        const rawValue = entry.slice(separatorIndex + 1).trim();
        if (!rawValue) {
            return null;
        }

        try {
            return decodeURIComponent(rawValue);
        } catch {
            return rawValue;
        }
    }

    return null;
}

function resolveCookieDomain(hostname: string) {
    const configured = process.env.AUTH_COOKIE_DOMAIN?.trim();
    if (configured) {
        return configured;
    }

    if (LOCAL_HOSTNAMES.has(hostname)) {
        return undefined;
    }

    if (
        hostname === DEFAULT_COOKIE_DOMAIN ||
        hostname.endsWith(`.${DEFAULT_COOKIE_DOMAIN}`)
    ) {
        return DEFAULT_COOKIE_DOMAIN;
    }

    return undefined;
}

function getCookieOptions(url: URL, maxAge: number, httpOnly: boolean) {
    return {
        httpOnly,
        sameSite: "Lax" as const,
        secure: !LOCAL_HOSTNAMES.has(url.hostname),
        maxAge,
        path: "/",
        domain: resolveCookieDomain(url.hostname),
    };
}

export function createOpaqueToken() {
    return randomBytes(32).toString("base64url");
}

export function hashToken(value: string) {
    return createHash("sha256").update(value).digest("hex");
}

export function safeEqual(left: string, right: string) {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    if (leftBuffer.length !== rightBuffer.length) {
        return false;
    }

    return timingSafeEqual(leftBuffer, rightBuffer);
}

export function buildSessionToken(sessionId: string, secret: string) {
    return `${sessionId}.${secret}`;
}

export function parseSessionToken(
    value: string | null | undefined,
): ParsedSessionToken | null {
    const token = value?.trim();
    if (!token) {
        return null;
    }

    const separatorIndex = token.indexOf(".");
    if (separatorIndex <= 0 || separatorIndex === token.length - 1) {
        return null;
    }

    const sessionId = token.slice(0, separatorIndex).trim();
    const secret = token.slice(separatorIndex + 1).trim();
    if (!sessionId || !secret) {
        return null;
    }

    return {
        sessionId,
        secret,
    };
}

export function getSessionExpiry(now = new Date(), ttlMs = DEFAULT_SESSION_TTL_MS) {
    return new Date(now.getTime() + ttlMs);
}

export function readSessionTokenFromRequest(req: Request) {
    return readCookieValue(req.headers.get("Cookie"), SESSION_COOKIE_NAME);
}

export function readSessionTokenFromContext(c: Context) {
    return readCookieValue(c.req.header("Cookie"), SESSION_COOKIE_NAME);
}

export function readCsrfTokenFromContext(c: Context) {
    return readCookieValue(c.req.header("Cookie"), CSRF_COOKIE_NAME);
}

export function setAuthCookies(
    c: Context,
    input: {
        sessionToken: string;
        csrfToken: string;
        expiresAt: Date;
    },
) {
    const url = new URL(c.req.url);
    const maxAge = Math.max(
        1,
        Math.floor((input.expiresAt.getTime() - Date.now()) / 1000),
    );

    setCookie(c, SESSION_COOKIE_NAME, input.sessionToken, {
        ...getCookieOptions(url, maxAge, true),
    });
    setCookie(c, CSRF_COOKIE_NAME, input.csrfToken, {
        ...getCookieOptions(url, maxAge, false),
    });
}

export function clearAuthCookies(c: Context) {
    const url = new URL(c.req.url);

    deleteCookie(c, SESSION_COOKIE_NAME, {
        ...getCookieOptions(url, 0, true),
    });
    deleteCookie(c, CSRF_COOKIE_NAME, {
        ...getCookieOptions(url, 0, false),
    });
}


import type {
    AuthSessionRecord,
    AuthSessionRepository,
} from "../../application/ports/AuthSessionRepository";
import { getRedisClient } from "../redis/redisClient";

const SESSION_KEY_PREFIX = "nicedj:auth:session:";

type StoredAuthSessionRecord = Omit<
    AuthSessionRecord,
    "expiresAt" | "revokedAt" | "createdAt" | "updatedAt" | "lastUsedAt"
> & {
    expiresAt: string;
    revokedAt: string | null;
    createdAt: string;
    updatedAt: string;
    lastUsedAt: string;
};

function getSessionKey(id: string) {
    return `${SESSION_KEY_PREFIX}${id}`;
}

function getTtlSeconds(expiresAt: Date) {
    return Math.max(
        1,
        Math.ceil((expiresAt.getTime() - Date.now()) / 1000),
    );
}

function serializeSession(
    session: AuthSessionRecord,
): StoredAuthSessionRecord {
    return {
        ...session,
        expiresAt: session.expiresAt.toISOString(),
        revokedAt: session.revokedAt?.toISOString() ?? null,
        createdAt: session.createdAt.toISOString(),
        updatedAt: session.updatedAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
    };
}

function parseDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function deserializeSession(raw: string) {
    try {
        const parsed = JSON.parse(raw) as Partial<StoredAuthSessionRecord>;
        if (
            typeof parsed.id !== "string" ||
            typeof parsed.userId !== "string" ||
            typeof parsed.username !== "string" ||
            typeof parsed.tokenHash !== "string" ||
            typeof parsed.csrfTokenHash !== "string" ||
            typeof parsed.expiresAt !== "string" ||
            typeof parsed.createdAt !== "string" ||
            typeof parsed.updatedAt !== "string" ||
            typeof parsed.lastUsedAt !== "string"
        ) {
            return null;
        }

        const expiresAt = parseDate(parsed.expiresAt);
        const createdAt = parseDate(parsed.createdAt);
        const updatedAt = parseDate(parsed.updatedAt);
        const lastUsedAt = parseDate(parsed.lastUsedAt);
        const revokedAt =
            parsed.revokedAt === null || parsed.revokedAt === undefined
                ? null
                : parseDate(parsed.revokedAt);

        if (!expiresAt || !createdAt || !updatedAt || !lastUsedAt) {
            return null;
        }

        return {
            id: parsed.id,
            userId: parsed.userId,
            username: parsed.username,
            tokenHash: parsed.tokenHash,
            csrfTokenHash: parsed.csrfTokenHash,
            userAgent:
                typeof parsed.userAgent === "string" ? parsed.userAgent : null,
            ipAddress:
                typeof parsed.ipAddress === "string" ? parsed.ipAddress : null,
            expiresAt,
            revokedAt,
            createdAt,
            updatedAt,
            lastUsedAt,
        } satisfies AuthSessionRecord;
    } catch {
        return null;
    }
}

export class RedisAuthSessionRepository implements AuthSessionRepository {
    private readonly redis = getRedisClient();

    async create(input: AuthSessionRecord): Promise<void> {
        await this.redis.send("SET", [
            getSessionKey(input.id),
            JSON.stringify(serializeSession(input)),
            "EX",
            String(getTtlSeconds(input.expiresAt)),
        ]);
    }

    async findById(id: string): Promise<AuthSessionRecord | null> {
        const record = await this.redis.get(getSessionKey(id));
        if (typeof record !== "string" || !record) {
            return null;
        }

        const parsed = deserializeSession(record);
        if (parsed) {
            return parsed;
        }

        await this.redis.del(getSessionKey(id));
        return null;
    }

    async revoke(id: string, _revokedAt: Date): Promise<void> {
        await this.redis.del(getSessionKey(id));
    }
}

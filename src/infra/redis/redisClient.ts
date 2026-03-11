import { RedisClient } from "bun";
import { describeConnectionTarget } from "../observability/connectionTarget";
import { logger, serializeError } from "../observability/logger";

const DEFAULT_REDIS_URL = "redis://127.0.0.1:6379";
const redisUrl = process.env.REDIS_URL?.trim() || DEFAULT_REDIS_URL;
const redisTarget = describeConnectionTarget(redisUrl, {
    defaultProtocol: "redis",
});
const redisLogger = logger.child({
    dependency: "redis",
    host: redisTarget.host,
    port: redisTarget.port,
    database: redisTarget.resource,
    protocol: redisTarget.protocol,
});

let redisClient: RedisClient | null = null;

export function getRedisClient() {
    if (redisClient) {
        return redisClient;
    }

    redisClient = new RedisClient(redisUrl);
    redisClient.onconnect = () => {
        redisLogger.info("redis.connection.connected");
    };
    redisClient.onclose = (error) => {
        redisLogger.error("redis.connection.closed", {
            error: serializeError(error),
        });
    };
    return redisClient;
}

export function getRedisConnectionLogFields() {
    return {
        host: redisTarget.host,
        port: redisTarget.port,
        database: redisTarget.resource,
        protocol: redisTarget.protocol,
    };
}

export async function pingRedis() {
    const client = getRedisClient();

    if (!client.connected) {
        await client.connect();
    }

    const response = await client.send("PING", []);
    if (response !== "PONG") {
        throw new Error(`Unexpected Redis PING response: ${String(response)}`);
    }
}

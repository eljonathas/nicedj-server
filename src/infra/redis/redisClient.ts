import { RedisClient } from "bun";

const DEFAULT_REDIS_URL = "redis://127.0.0.1:6379";

let redisClient: RedisClient | null = null;

export function getRedisClient() {
    if (redisClient) {
        return redisClient;
    }

    redisClient = new RedisClient(
        process.env.REDIS_URL?.trim() || DEFAULT_REDIS_URL,
    );
    return redisClient;
}

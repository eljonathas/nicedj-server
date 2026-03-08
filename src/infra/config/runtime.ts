const LOCAL_DATABASE_URL = "postgres://postgres:postgres@localhost:5432/nicedj";

type Env = Record<string, string | undefined>;

export function resolveDatabaseUrl(env: Env) {
    const databaseUrl = env.DATABASE_URL?.trim();
    if (databaseUrl) {
        return databaseUrl;
    }

    const nodeEnv = (env.NODE_ENV || "development").toLowerCase();
    if (nodeEnv === "development" || nodeEnv === "test") {
        return LOCAL_DATABASE_URL;
    }

    throw new Error("DATABASE_URL environment variable is required");
}

export function resolveSeedAdminConfig(env: Env) {
    const email = env.DEMO_ADMIN_EMAIL?.trim();
    const password = env.DEMO_ADMIN_PASSWORD?.trim();

    if (!email) {
        throw new Error("DEMO_ADMIN_EMAIL environment variable is required");
    }

    if (!password) {
        throw new Error("DEMO_ADMIN_PASSWORD environment variable is required");
    }

    return {
        email,
        password,
    };
}

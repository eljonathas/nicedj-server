import { describe, expect, it } from "bun:test";
import {
    resolveDatabaseUrl,
    resolveSeedAdminConfig,
} from "./runtime";

describe("runtime config", () => {
    it("requires DATABASE_URL outside development and test", () => {
        expect(() =>
            resolveDatabaseUrl({
                NODE_ENV: "staging",
            }),
        ).toThrow("DATABASE_URL environment variable is required");
    });

    it("allows the local database fallback in development", () => {
        expect(
            resolveDatabaseUrl({
                NODE_ENV: "development",
            }),
        ).toBe("postgres://postgres:postgres@localhost:5432/nicedj");
    });

    it("does not expose predictable demo credentials", () => {
        const config = resolveSeedAdminConfig({
            DEMO_ADMIN_EMAIL: "admin@nicedj.com",
            DEMO_ADMIN_PASSWORD: "secret123",
        });

        expect(config.email).toBe("admin@nicedj.com");
        expect(config.password).toBe("secret123");
    });

    it("fails when the seed password is omitted", () => {
        expect(() =>
            resolveSeedAdminConfig({
                DEMO_ADMIN_EMAIL: "admin@nicedj.com",
            }),
        ).toThrow("DEMO_ADMIN_PASSWORD environment variable is required");
    });
});

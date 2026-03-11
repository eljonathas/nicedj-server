import { describe, expect, it } from "bun:test";
import {
    checkExternalDependencies,
    type ExternalDependencyCheckResult,
} from "./externalDependencyChecks";

describe("checkExternalDependencies", () => {
    it("returns ok when every dependency check succeeds", async () => {
        const result = await checkExternalDependencies({
            source: "startup",
            logFailures: false,
            logSuccesses: false,
            logSummary: false,
            definitions: [
                {
                    name: "database",
                    fields: { host: "db.internal" },
                    check: async () => {},
                },
                {
                    name: "redis",
                    fields: { host: "redis.internal" },
                    check: async () => {},
                },
            ],
        });

        expect(result.ok).toBe(true);
        expect(result.results).toHaveLength(2);
        expect(result.results).toEqual(
            expect.arrayContaining<ExternalDependencyCheckResult>([
                expect.objectContaining({
                    name: "database",
                    status: "ok",
                }),
                expect.objectContaining({
                    name: "redis",
                    status: "ok",
                }),
            ]),
        );
    });

    it("marks the result as unhealthy when a dependency check fails", async () => {
        const result = await checkExternalDependencies({
            source: "health",
            logFailures: false,
            logSuccesses: false,
            logSummary: false,
            definitions: [
                {
                    name: "database",
                    fields: { host: "db.internal" },
                    check: async () => {},
                },
                {
                    name: "redis",
                    fields: { host: "redis.internal" },
                    check: async () => {
                        throw new Error("Redis unavailable");
                    },
                },
            ],
        });

        expect(result.ok).toBe(false);
        expect(result.results).toEqual(
            expect.arrayContaining<ExternalDependencyCheckResult>([
                expect.objectContaining({
                    name: "redis",
                    status: "error",
                    error: expect.objectContaining({
                        message: "Redis unavailable",
                    }),
                }),
            ]),
        );
    });

    it("fails the check when a dependency exceeds the timeout", async () => {
        const result = await checkExternalDependencies({
            source: "startup",
            timeoutMs: 10,
            logFailures: false,
            logSuccesses: false,
            logSummary: false,
            definitions: [
                {
                    name: "database",
                    fields: { host: "db.internal" },
                    check: () =>
                        new Promise<void>((resolve) => {
                            setTimeout(resolve, 50);
                        }),
                },
            ],
        });

        expect(result.ok).toBe(false);
        expect(result.results).toEqual([
            expect.objectContaining({
                name: "database",
                status: "error",
                error: expect.objectContaining({
                    message:
                        "database connection check timed out after 10ms",
                }),
            }),
        ]);
    });
});

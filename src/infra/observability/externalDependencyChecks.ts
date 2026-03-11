import {
    getDatabaseConnectionLogFields,
    pingDatabase,
} from "../db/index";
import {
    getRedisConnectionLogFields,
    pingRedis,
} from "../redis/redisClient";
import { logger, serializeError } from "./logger";

type DependencyName = "database" | "redis";
type CheckSource = "startup" | "health";

type DependencyDefinition = {
    name: DependencyName;
    fields: Record<string, unknown>;
    check: () => Promise<void>;
};

export type ExternalDependencyCheckResult = {
    name: DependencyName;
    status: "ok" | "error";
    durationMs: number;
    error?: ReturnType<typeof serializeError>;
};

type CheckExternalDependenciesOptions = {
    definitions?: DependencyDefinition[];
    source: CheckSource;
    timeoutMs?: number;
    logSuccesses?: boolean;
    logFailures?: boolean;
    logSummary?: boolean;
};

const DEFAULT_TIMEOUT_MS = Number(
    process.env.EXTERNAL_DEPENDENCY_CHECK_TIMEOUT_MS || 5000,
);

function getDependencyDefinitions(): DependencyDefinition[] {
    return [
        {
            name: "database",
            fields: getDatabaseConnectionLogFields(),
            check: pingDatabase,
        },
        {
            name: "redis",
            fields: getRedisConnectionLogFields(),
            check: pingRedis,
        },
    ];
}

function getDurationMs(startedAt: number) {
    return Math.round(performance.now() - startedAt);
}

function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    dependencyName: DependencyName,
) {
    return new Promise<T>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
            reject(
                new Error(
                    `${dependencyName} connection check timed out after ${timeoutMs}ms`,
                ),
            );
        }, timeoutMs);

        promise
            .then((value) => {
                clearTimeout(timeoutId);
                resolve(value);
            })
            .catch((error) => {
                clearTimeout(timeoutId);
                reject(error);
            });
    });
}

export async function checkExternalDependencies(
    options: CheckExternalDependenciesOptions,
) {
    const dependencyLogger = logger.child({ source: options.source });
    const timeoutMs =
        typeof options.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
            ? options.timeoutMs
            : DEFAULT_TIMEOUT_MS;
    const definitions = options.definitions ?? getDependencyDefinitions();
    const startedAt = performance.now();

    const results = await Promise.all(
        definitions.map(async (definition) => {
            const dependencyStartedAt = performance.now();

            try {
                await withTimeout(definition.check(), timeoutMs, definition.name);

                const result: ExternalDependencyCheckResult = {
                    name: definition.name,
                    status: "ok",
                    durationMs: getDurationMs(dependencyStartedAt),
                };

                if (options.logSuccesses) {
                    dependencyLogger.info(
                        `${options.source}.dependency.check_succeeded`,
                        {
                            dependency: definition.name,
                            durationMs: result.durationMs,
                            ...definition.fields,
                        },
                    );
                }

                return result;
            } catch (error) {
                const result: ExternalDependencyCheckResult = {
                    name: definition.name,
                    status: "error",
                    durationMs: getDurationMs(dependencyStartedAt),
                    error: serializeError(error),
                };

                if (options.logFailures) {
                    dependencyLogger.error(
                        `${options.source}.dependency.check_failed`,
                        {
                            dependency: definition.name,
                            durationMs: result.durationMs,
                            error: result.error,
                            ...definition.fields,
                        },
                    );
                }

                return result;
            }
        }),
    );

    const ok = results.every((result) => result.status === "ok");

    if (options.logSummary) {
        const summaryFields = {
            durationMs: getDurationMs(startedAt),
            dependencies: results.map((result) => ({
                name: result.name,
                status: result.status,
                durationMs: result.durationMs,
            })),
        };

        if (ok) {
            dependencyLogger.info(
                `${options.source}.dependencies.ready`,
                summaryFields,
            );
        } else {
            dependencyLogger.error(
                `${options.source}.dependencies.unhealthy`,
                summaryFields,
            );
        }
    }

    return {
        ok,
        results,
    };
}

export async function ensureExternalDependenciesReady() {
    const result = await checkExternalDependencies({
        source: "startup",
        logSuccesses: true,
        logFailures: true,
        logSummary: true,
    });

    if (!result.ok) {
        throw new Error(
            `External dependency checks failed: ${result.results
                .filter((dependency) => dependency.status === "error")
                .map((dependency) => dependency.name)
                .join(", ")}`,
        );
    }
}

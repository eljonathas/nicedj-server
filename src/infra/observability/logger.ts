type LogLevel = "info" | "warn" | "error";

export type LogFields = Record<string, unknown>;

export type AppLogger = {
    child(bindings: LogFields): AppLogger;
    info(event: string, fields?: LogFields): void;
    warn(event: string, fields?: LogFields): void;
    error(event: string, fields?: LogFields): void;
};

const SERVICE_NAME = "nicedj-server";

function shouldWriteLogs() {
    return (
        process.env.NODE_ENV !== "test" ||
        process.env.ENABLE_TEST_LOGS === "true"
    );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Object.prototype.toString.call(value) === "[object Object]";
}

function normalizeValue(value: unknown): unknown {
    if (value === undefined) {
        return undefined;
    }

    if (value === null) {
        return null;
    }

    if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
    ) {
        return value;
    }

    if (typeof value === "bigint") {
        return value.toString();
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    if (value instanceof URL) {
        return value.toString();
    }

    if (value instanceof Error) {
        return serializeError(value);
    }

    if (Array.isArray(value)) {
        return value
            .map((entry) => normalizeValue(entry))
            .filter((entry) => entry !== undefined);
    }

    if (isPlainObject(value)) {
        const normalizedEntries = Object.entries(value)
            .map(([key, entry]) => [key, normalizeValue(entry)] as const)
            .filter((entry) => entry[1] !== undefined);
        return Object.fromEntries(normalizedEntries);
    }

    return String(value);
}

export function serializeError(error: unknown) {
    if (error instanceof Error) {
        return {
            name: error.name,
            message: error.message,
            stack: error.stack,
        };
    }

    return {
        message: typeof error === "string" ? error : "Unknown error",
    };
}

class StructuredLogger implements AppLogger {
    constructor(private readonly bindings: LogFields = {}) {}

    child(bindings: LogFields): AppLogger {
        return new StructuredLogger({
            ...this.bindings,
            ...bindings,
        });
    }

    info(event: string, fields: LogFields = {}) {
        this.write("info", event, fields);
    }

    warn(event: string, fields: LogFields = {}) {
        this.write("warn", event, fields);
    }

    error(event: string, fields: LogFields = {}) {
        this.write("error", event, fields);
    }

    private write(level: LogLevel, event: string, fields: LogFields) {
        if (!shouldWriteLogs()) {
            return;
        }

        const payload = normalizeValue({
            timestamp: new Date().toISOString(),
            level,
            service: SERVICE_NAME,
            env: process.env.NODE_ENV || "development",
            event,
            ...this.bindings,
            ...fields,
        });

        try {
            const line = JSON.stringify(payload);
            if (level === "error") {
                console.error(line);
                return;
            }

            console.log(line);
        } catch (error) {
            console.error(
                JSON.stringify({
                    timestamp: new Date().toISOString(),
                    level: "error",
                    service: SERVICE_NAME,
                    env: process.env.NODE_ENV || "development",
                    event: "logger.serialization_failed",
                    error: serializeError(error),
                }),
            );
        }
    }
}

export const logger: AppLogger = new StructuredLogger();

import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { resolveDatabaseUrl } from "../config/runtime";
import { describeConnectionTarget } from "../observability/connectionTarget";

const connectionString = resolveDatabaseUrl(process.env);
const databaseTarget = describeConnectionTarget(connectionString, {
    defaultProtocol: "postgres",
});

const client = postgres(connectionString);
export const db = drizzle(client, { schema });

export function getDatabaseConnectionLogFields() {
    return {
        host: databaseTarget.host,
        port: databaseTarget.port,
        database: databaseTarget.resource,
        protocol: databaseTarget.protocol,
    };
}

export async function pingDatabase() {
    await client`select 1`;
}

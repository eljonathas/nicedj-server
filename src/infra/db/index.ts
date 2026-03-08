import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { resolveDatabaseUrl } from "../config/runtime";

const connectionString = resolveDatabaseUrl(process.env);

const client = postgres(connectionString);
export const db = drizzle(client, { schema });

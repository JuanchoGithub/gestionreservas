import { createRequire } from "node:module";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getConfig } from "@/lib/env";
import * as schema from "./schema";

export type Database = PgliteDatabase<typeof schema>;

interface DbGlobal {
  __gestionreservasDb?: Database;
  __gestionreservasClient?: { kind: "pglite" | "postgres"; close: () => Promise<void> };
}

const globalForDb = globalThis as unknown as DbGlobal;

export function usingEmbeddedDatabase(): boolean {
  return !getConfig().databaseUrl;
}

function createDatabase(): Database {
  const { databaseUrl } = getConfig();

  if (databaseUrl) {
    const client = postgres(databaseUrl, {
      max: 1,
      prepare: false,
      idle_timeout: 20,
      connect_timeout: 15,
      onnotice: () => {},
    });
    globalForDb.__gestionreservasClient = {
      kind: "postgres",
      close: async () => {
        await client.end({ timeout: 5 });
      },
    };
    // postgres-js and pglite expose the same query-builder surface; the cast
    // keeps a single `Database` type for every call site.
    return drizzlePostgres(client, { schema }) as unknown as Database;
  }

  if (process.env.NODE_ENV === "production") {
    const allowEmbedded = process.env.ALLOW_EMBEDDED_DB === "true";
    const onVercel = process.env.VERCEL === "1";
    if (!allowEmbedded || onVercel) {
      throw new Error(
        "DATABASE_URL is not set. Serverless deployments must point at a real Postgres database. On a single VPS with a persistent disk, set ALLOW_EMBEDDED_DB=true to use the embedded database instead.",
      );
    }
  }

  const require = createRequire(import.meta.url);
  const { PGlite } = require("@electric-sql/pglite") as typeof import("@electric-sql/pglite");
  const client = new PGlite(process.env.PGLITE_PATH ?? ".pglite");
  globalForDb.__gestionreservasClient = {
    kind: "pglite",
    close: async () => {
      await client.close();
    },
  };
  return drizzlePglite(client, { schema });
}

export function getDb(): Database {
  return (globalForDb.__gestionreservasDb ??= createDatabase());
}

export async function closeDb(): Promise<void> {
  await globalForDb.__gestionreservasClient?.close();
  globalForDb.__gestionreservasClient = undefined;
  globalForDb.__gestionreservasDb = undefined;
}

export { schema };

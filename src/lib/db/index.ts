import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { getConfig } from "@/lib/env";
import * as schema from "./schema";

export type Database = LibSQLDatabase<typeof schema>;

interface DbGlobal {
  __gestionreservasDb?: Database;
  __gestionreservasClient?: Client;
}

const globalForDb = globalThis as unknown as DbGlobal;

/** Host of the configured database, for diagnostics (never includes the token). */
export function databaseDescription(): string {
  const { tursoDatabaseUrl } = getConfig();
  if (!tursoDatabaseUrl) return "local-file";
  try {
    return new URL(tursoDatabaseUrl).host;
  } catch {
    return "invalid-url";
  }
}

/** True when no remote Turso database is configured (local SQLite file). */
export function usingEmbeddedDatabase(): boolean {
  return !getConfig().tursoDatabaseUrl;
}

function createDatabase(): Database {
  const { tursoDatabaseUrl, tursoAuthToken } = getConfig();
  const url = tursoDatabaseUrl ?? "file:local.db";

  if (!tursoDatabaseUrl) {
    const onVercel = process.env.VERCEL === "1";
    const allowEmbedded = process.env.ALLOW_EMBEDDED_DB === "true";
    if (onVercel || (process.env.NODE_ENV === "production" && !allowEmbedded)) {
      throw new Error(
        "TURSO_DATABASE_URL is not set. Serverless deployments must point at a Turso/libSQL database. On a single VPS with a persistent disk, set ALLOW_EMBEDDED_DB=true to use a local SQLite file instead.",
      );
    }
  }

  const client = createClient({ url, authToken: tursoAuthToken ?? undefined });
  globalForDb.__gestionreservasClient = client;

  // SQLite leaves foreign keys off by default; the statements below are queued
  // in order, so this runs before any application query.
  void client.execute("PRAGMA foreign_keys = ON").catch(() => {});

  return drizzle(client, { schema });
}

export function getDb(): Database {
  return (globalForDb.__gestionreservasDb ??= createDatabase());
}

export async function closeDb(): Promise<void> {
  globalForDb.__gestionreservasClient?.close();
  globalForDb.__gestionreservasClient = undefined;
  globalForDb.__gestionreservasDb = undefined;
}

export { schema };

import "./load-env";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getConfig } from "../src/lib/env";

/**
 * Apply the SQL migrations in ./drizzle to whichever database is configured:
 * a remote Turso database, or the local SQLite file used for development.
 */
async function main() {
  const { tursoDatabaseUrl, tursoAuthToken } = getConfig();
  const url = tursoDatabaseUrl ?? "file:local.db";

  const client = createClient({ url, authToken: tursoAuthToken ?? undefined });
  try {
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    console.log(
      tursoDatabaseUrl
        ? "Migrations applied to TURSO_DATABASE_URL."
        : "Migrations applied to the local SQLite database (local.db).",
    );
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import { defineConfig } from "drizzle-kit";

const url = process.env.TURSO_DATABASE_URL?.trim() || "file:local.db";
const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;

/**
 * Turso/libSQL for both remote production and the local SQLite file, so the
 * same migrations apply everywhere and no service is needed for development.
 */
export default defineConfig({
  dialect: "turso",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url, authToken },
  strict: false,
  verbose: true,
});

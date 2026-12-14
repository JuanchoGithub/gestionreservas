import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL?.trim();

/**
 * Without DATABASE_URL, drizzle-kit targets the embedded PGlite directory used
 * by local dev, so migrations can be generated and applied with no services.
 */
export default defineConfig(
  url
    ? {
        dialect: "postgresql",
        schema: "./src/lib/db/schema.ts",
        out: "./drizzle",
        dbCredentials: { url },
        strict: false,
        verbose: true,
      }
    : {
        dialect: "postgresql",
        driver: "pglite",
        schema: "./src/lib/db/schema.ts",
        out: "./drizzle",
        dbCredentials: { url: process.env.PGLITE_PATH ?? "./.pglite" },
        strict: false,
        verbose: true,
      },
);

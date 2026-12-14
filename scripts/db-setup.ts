import "./load-env";
import { getConfig } from "../src/lib/env";

/**
 * Apply the SQL migrations in ./drizzle to whichever database is configured:
 * a real Postgres (DATABASE_URL) or the embedded PGlite directory used locally.
 */
async function main() {
  const { databaseUrl } = getConfig();

  if (databaseUrl) {
    const postgres = (await import("postgres")).default;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const client = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    await client.end();
    console.log("Migrations applied to DATABASE_URL.");
    return;
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = new PGlite(process.env.PGLITE_PATH ?? ".pglite");
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.close();
  console.log(`Migrations applied to embedded database at ${process.env.PGLITE_PATH ?? ".pglite"}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import "./load-env";
import { closeDb } from "../src/lib/db";
import { runSync } from "../src/lib/sync";

/**
 * One-shot sync, handy as a VPS cron job running every five minutes.
 */
async function main() {
  const summary = await runSync();
  console.log(JSON.stringify(summary, null, 2));
  const failed = summary.properties.some((property) =>
    property.sources.some((source) => source.status === "error"),
  );
  await closeDb();
  process.exit(failed ? 1 : 0);
}

main().catch(async (error) => {
  console.error(error);
  await closeDb();
  process.exit(1);
});

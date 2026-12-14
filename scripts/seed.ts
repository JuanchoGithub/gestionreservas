import "./load-env";
import { closeDb, getDb } from "../src/lib/db";
import { properties } from "../src/lib/db/schema";
import { getConfig } from "../src/lib/env";
import { randomBytes } from "node:crypto";

/**
 * Creates a property so you can try the dashboard locally.
 *
 *   npm run seed
 *   npm run seed -- --fixtures      # point at `npm run feed-server`
 */
async function main() {
  const db = getDb();
  const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("-"));
  const name = positional[0] ?? "Depto de demostración";
  const useFixtures = process.argv.includes("--fixtures");

  const [created] = await db
    .insert(properties)
    .values({
      name,
      timezone: "Europe/Madrid",
      airbnbImportUrl: useFixtures ? "http://localhost:4010/airbnb.ics" : null,
      bookingImportUrl: useFixtures ? "http://localhost:4010/booking.ics" : null,
      feedToken: randomBytes(24).toString("base64url"),
    })
    .returning();

  const base = getConfig().appUrl;
  console.log(`Propiedad creada: ${created.name} (${created.id})`);
  console.log(`Panel:         ${base}/properties/${created.id}`);
  console.log(`Para Airbnb:   ${base}/api/ical/${created.feedToken}/airbnb.ics`);
  console.log(`Para Booking:  ${base}/api/ical/${created.feedToken}/booking.ics`);
  if (useFixtures) {
    console.log(
      "Las URLs de origen apuntan a http://localhost:4010 (ejecutá `npm run feed-server`).",
    );
  }

  await closeDb();
}

main().catch(async (error) => {
  console.error(error);
  await closeDb();
  process.exit(1);
});

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.GR_TURSO_URL = ":memory:";
process.env.ALLOW_PRIVATE_FEED_HOSTS = "true";
process.env.ICS_DOMAIN = "gestionreservas.local";
process.env.ADMIN_PASSWORD = "test-password";
process.env.AUTH_SECRET = "test-secret";
delete process.env.GR_TURSO_TOKEN;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;

const { getDb, closeDb } = await import("@/lib/db");
const { events, properties, conflicts, syncLogs } = await import("@/lib/db/schema");
const { migrate } = await import("drizzle-orm/libsql/migrator");
const { syncProperty } = await import("@/lib/sync");
const { renderPropertyFeed } = await import("@/lib/feed");
const { eq } = await import("drizzle-orm");

interface Fixture {
  uid: string;
  start: string;
  end: string;
  summary: string;
  description?: string;
  status?: string;
}

function makeIcs(items: Fixture[]): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//fixture//EN"];
  for (const item of items) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${item.uid}`,
      `DTSTART;VALUE=DATE:${item.start.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${item.end.replace(/-/g, "")}`,
      `SUMMARY:${item.summary}`,
      ...(item.description ? [`DESCRIPTION:${item.description}`] : []),
      `STATUS:${item.status ?? "CONFIRMED"}`,
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

let server: Server;
let airbnbFeed = "";
let bookingFeed = "";
let property: typeof properties.$inferSelect;

beforeAll(async () => {
  await migrate(getDb(), { migrationsFolder: path.resolve("drizzle") });

  airbnbFeed = makeIcs([
    { uid: "air-100", start: "2027-01-10", end: "2027-01-13", summary: "Reserved - Ana" },
    { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "Reserved (Booking.com)" },
  ]);
  bookingFeed = makeIcs([
    { uid: "echo-air-100", start: "2027-01-10", end: "2027-01-13", summary: "Airbnb (Not available)" },
    { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "CLOSED - Not available" },
  ]);

  server = createServer((req, res) => {
    if (req.url === "/airbnb.ics") {
      res.writeHead(200, { "content-type": "text/calendar" });
      res.end(airbnbFeed);
      return;
    }
    if (req.url === "/booking.ics") {
      res.writeHead(200, { "content-type": "text/calendar" });
      res.end(bookingFeed);
      return;
    }
    res.writeHead(404).end("not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  const db = getDb();
  const [created] = await db
    .insert(properties)
    .values({
      name: "Test apartment",
      timezone: "Europe/Madrid",
      airbnbImportUrl: `http://127.0.0.1:${port}/airbnb.ics`,
      bookingImportUrl: `http://127.0.0.1:${port}/booking.ics`,
      feedToken: "test-feed-token",
    })
    .returning();
  property = created;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDb();
});

async function allEvents() {
  return getDb().select().from(events).where(eq(events.propertyId, property.id));
}

describe("end-to-end sync", () => {
  it("imports both feeds and separates native bookings from mirrored blocks", async () => {
    const result = await syncProperty(property);
    expect(result.sources.map((s) => s.status)).toEqual(["success", "success"]);
    expect(result.newBookings).toBe(2);

    const rows = await allEvents();
    expect(rows).toHaveLength(4);

    const airbnb = rows.filter((row) => row.source === "airbnb");
    const booking = rows.filter((row) => row.source === "booking");

    const nativeAirbnb = airbnb.find((row) => row.externalUid === "air-100")!;
    const airbnbEcho = airbnb.find((row) => row.externalUid === "bkg-200")!;
    const nativeBooking = booking.find((row) => row.externalUid === "bkg-200")!;
    const bookingEcho = booking.find((row) => row.externalUid === "echo-air-100")!;

    expect(nativeAirbnb.isEcho).toBe(false);
    expect(nativeBooking.isEcho).toBe(false);
    expect(airbnbEcho.isEcho).toBe(true);
    expect(airbnbEcho.echoReason).toBe("platform-summary");
    expect(bookingEcho.isEcho).toBe(true);
    expect(bookingEcho.echoReason).toBe("platform-summary");

    // The mirrored Booking block must not be published back to Booking.com and
    // vice versa: each feed only carries the other platform's native bookings.
    const forBooking = (await renderPropertyFeed(property, "booking")).body;
    const forAirbnb = (await renderPropertyFeed(property, "airbnb")).body;
    expect(forBooking).toContain("SUMMARY:Reservado (Airbnb)");
    expect(forBooking).not.toContain("SUMMARY:Reservado (Booking.com)");
    expect(forAirbnb).toContain("SUMMARY:Reservado (Booking.com)");
    expect(forAirbnb).not.toContain("SUMMARY:Reservado (Airbnb)");
    expect((forBooking.match(/BEGIN:VEVENT/g) ?? []).length).toBe(1);
    expect((forAirbnb.match(/BEGIN:VEVENT/g) ?? []).length).toBe(1);
  });

  it("publishes manual blocks to both feeds", async () => {
    const db = getDb();
    await db.insert(events).values({
      propertyId: property.id,
      source: "manual",
      startDate: "2027-02-05",
      endDate: "2027-02-08",
      summary: "Maintenance",
      status: "confirmed",
    });

    const forAirbnb = (await renderPropertyFeed(property, "airbnb")).body;
    const forBooking = (await renderPropertyFeed(property, "booking")).body;
    expect(forAirbnb).toContain("SUMMARY:Bloqueado (anfitrión)");
    expect(forBooking).toContain("SUMMARY:Bloqueado (anfitrión)");
  });

  it("detects overlaps between native bookings and keeps the feeds intact", async () => {
    airbnbFeed = makeIcs([
      { uid: "air-100", start: "2027-01-10", end: "2027-01-13", summary: "Reserved - Ana" },
      { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "Reserved (Booking.com)" },
      { uid: "air-300", start: "2027-03-01", end: "2027-03-05", summary: "Reserved - Luis" },
    ]);
    bookingFeed = makeIcs([
      { uid: "echo-air-100", start: "2027-01-10", end: "2027-01-13", summary: "Airbnb (Not available)" },
      { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "CLOSED - Not available" },
      { uid: "bkg-300", start: "2027-03-03", end: "2027-03-06", summary: "Guest reservation" },
    ]);

    const result = await syncProperty(property);
    expect(result.conflicts.detected).toBe(1);

    const open = await getDb().select().from(conflicts).where(eq(conflicts.propertyId, property.id));
    expect(open).toHaveLength(1);
    expect(open[0].resolvedAt).toBeNull();
  });

  it("requires two missing syncs before reopening dates", async () => {
    bookingFeed = makeIcs([
      { uid: "echo-air-100", start: "2027-01-10", end: "2027-01-13", summary: "Airbnb (Not available)" },
      { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "CLOSED - Not available" },
    ]);

    await syncProperty(property);
    let rows = await allEvents();
    const stillConfirmed = rows.find((row) => row.externalUid === "bkg-300")!;
    expect(stillConfirmed.status).toBe("confirmed");
    expect(stillConfirmed.missedSyncs).toBe(1);

    const logs = await getDb().select().from(syncLogs).where(eq(syncLogs.propertyId, property.id));
    expect(logs.filter((log) => log.status === "success").length).toBeGreaterThanOrEqual(2);

    const second = await syncProperty(property);
    expect(second.sources.find((s) => s.source === "booking")?.cancelled).toBe(1);

    rows = await allEvents();
    const cancelled = rows.find((row) => row.externalUid === "bkg-300")!;
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelledAt).not.toBeNull();

    const open = await getDb()
      .select()
      .from(conflicts)
      .where(eq(conflicts.propertyId, property.id));
    expect(open[0].resolvedAt).not.toBeNull();

    const forAirbnb = (await renderPropertyFeed(property, "airbnb")).body;
    expect(forAirbnb).not.toContain("20270303");
  });

  it("honours a cancellation status immediately", async () => {
    bookingFeed = makeIcs([
      { uid: "echo-air-100", start: "2027-01-10", end: "2027-01-13", summary: "Airbnb (Not available)" },
      { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "CLOSED - Not available" },
      { uid: "bkg-400", start: "2027-04-01", end: "2027-04-03", summary: "Guest", status: "CANCELLED" },
    ]);
    await syncProperty(property);
    const rows = await allEvents();
    expect(rows.find((row) => row.externalUid === "bkg-400")).toBeUndefined();
  });

  it("drops a mirrored block that comes back with our own UID", async () => {
    const nativeAirbnb = (await allEvents()).find((row) => row.externalUid === "air-100")!;
    bookingFeed = makeIcs([
      { uid: "echo-air-100", start: "2027-01-10", end: "2027-01-13", summary: "Airbnb (Not available)" },
      { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "CLOSED - Not available" },
      {
        uid: `gr-${nativeAirbnb.id}@gestionreservas.local`,
        start: "2027-05-01",
        end: "2027-05-03",
        summary: "CLOSED - Not available",
      },
    ]);

    await syncProperty(property);
    const rows = await allEvents();
    const echoed = rows.find((row) => row.startDate === "2027-05-01")!;
    expect(echoed.isEcho).toBe(true);
    expect(echoed.echoReason).toBe("uid-marker");

    const forAirbnb = (await renderPropertyFeed(property, "airbnb")).body;
    expect(forAirbnb).not.toContain("20270501");
  });

  it("recognises our description marker when the platform rewrites the UID", async () => {
    bookingFeed = makeIcs([
      { uid: "echo-air-100", start: "2027-01-10", end: "2027-01-13", summary: "Airbnb (Not available)" },
      { uid: "bkg-200", start: "2027-01-20", end: "2027-01-22", summary: "CLOSED - Not available" },
      {
        uid: "bkg-desc-500",
        start: "2027-06-10",
        end: "2027-06-12",
        summary: "CLOSED - Not available",
        description: "gestionreservas-sync:0b0e5a3a-1111-2222-3333-444455556666",
      },
    ]);

    await syncProperty(property);
    const rows = await allEvents();
    const marked = rows.find((row) => row.externalUid === "bkg-desc-500")!;
    expect(marked.isEcho).toBe(true);
    expect(marked.echoReason).toBe("text-marker");

    const forAirbnb = (await renderPropertyFeed(property, "airbnb")).body;
    expect(forAirbnb).not.toContain("20270610");
  });

  it("does not cancel anything when an upstream feed breaks", async () => {
    const before = (await allEvents()).filter((row) => row.source === "booking" && row.status === "confirmed").length;
    bookingFeed = "<html>service unavailable</html>";
    const result = await syncProperty(property);
    const bookingResult = result.sources.find((source) => source.source === "booking")!;
    expect(bookingResult.status).toBe("error");

    const after = (await allEvents()).filter((row) => row.source === "booking" && row.status === "confirmed").length;
    expect(after).toBe(before);
  });
});

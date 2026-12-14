import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { type EventRow, type Property, events } from "@/lib/db/schema";
import { getConfig } from "@/lib/env";
import { echoMarker } from "@/lib/ics/echo";
import { type FeedEvent, buildFeed, feedSummary } from "@/lib/ics/generate";

export type FeedPlatform = "airbnb" | "booking";

export interface RenderedFeed {
  body: string;
  etag: string;
}

/** Which of our canonical event sources are published to a given platform. */
export function sourcesFor(platform: FeedPlatform): Array<"airbnb" | "booking" | "manual"> {
  return platform === "airbnb" ? ["booking", "manual"] : ["airbnb", "manual"];
}

export function feedUid(eventId: string, domain: string): string {
  return `gr-${eventId}@${domain}`;
}

export function toFeedEvent(row: Pick<EventRow, "id" | "source" | "startDate" | "endDate" | "updatedAt">, domain: string): FeedEvent {
  return {
    uid: feedUid(row.id, domain),
    startDate: row.startDate,
    endDate: row.endDate,
    summary: feedSummary(row.source),
    // Never include guest names or platform references: this feed is public and
    // the other platform's guests would see them.
    description: echoMarker(row.id),
    stamp: row.updatedAt,
  };
}

export async function renderPropertyFeed(
  property: Property,
  platform: FeedPlatform,
  options: { onlyEventId?: string } = {},
): Promise<RenderedFeed> {
  const db = getDb();
  const { icsDomain } = getConfig();

  const conditions = [
    eq(events.propertyId, property.id),
    eq(events.status, "confirmed"),
    eq(events.isEcho, false),
    inArray(events.source, sourcesFor(platform)),
  ];
  if (options.onlyEventId) conditions.push(eq(events.id, options.onlyEventId));

  const rows = await db
    .select()
    .from(events)
    .where(and(...conditions))
    .orderBy(events.startDate, events.id);

  const body = buildFeed({
    name: `${property.name} — disponibilidad para ${platform === "airbnb" ? "Airbnb" : "Booking.com"}`,
    timezone: property.timezone,
    events: rows.map((row) => toFeedEvent(row, icsDomain)),
  });

  return { body, etag: `"${createHash("sha1").update(body).digest("hex")}"` };
}

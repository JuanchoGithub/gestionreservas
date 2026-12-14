import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { type ISODate, todayInTimeZone } from "@/lib/dates";
import { getDb } from "@/lib/db";
import {
  type EventRow,
  type Property,
  type SyncLog,
  conflicts,
  events,
  properties,
  syncLogs,
} from "@/lib/db/schema";
import type { FeedSource } from "@/lib/sync";

export async function getPropertyById(id: string): Promise<Property | null> {
  const db = getDb();
  const [row] = await db.select().from(properties).where(eq(properties.id, id)).limit(1);
  return row ?? null;
}

export async function getPropertyByToken(token: string): Promise<Property | null> {
  const db = getDb();
  const [row] = await db.select().from(properties).where(eq(properties.feedToken, token)).limit(1);
  return row ?? null;
}

export interface SourceHealth {
  lastLog: SyncLog | null;
  consecutiveFailures: number;
  lastSuccessAt: Date | null;
}

export interface PropertyOverview {
  property: Property;
  counts: { airbnb: number; booking: number; manual: number };
  upcoming: number;
  occupiedToday: boolean;
  health: Record<FeedSource, SourceHealth>;
}

export async function listPropertyOverviews(): Promise<PropertyOverview[]> {
  const db = getDb();
  const props = await db.select().from(properties).orderBy(asc(properties.createdAt));
  if (props.length === 0) return [];

  const ids = props.map((property) => property.id);
  const allEvents = await db
    .select({
      propertyId: events.propertyId,
      source: events.source,
      startDate: events.startDate,
      endDate: events.endDate,
    })
    .from(events)
    .where(and(inArray(events.propertyId, ids), eq(events.status, "confirmed"), eq(events.isEcho, false)));

  const logs = await db
    .select()
    .from(syncLogs)
    .where(inArray(syncLogs.propertyId, ids))
    .orderBy(desc(syncLogs.startedAt))
    .limit(400);

  return props.map((property) => {
    const today = todayInTimeZone(property.timezone);
    const rows = allEvents.filter((row) => row.propertyId === property.id);
    const propertyLogs = logs.filter((log) => log.propertyId === property.id);

    const healthFor = (source: FeedSource): SourceHealth => {
      const sourceLogs = propertyLogs.filter((log) => log.source === source);
      let consecutiveFailures = 0;
      for (const log of sourceLogs) {
        if (log.status !== "error") break;
        consecutiveFailures++;
      }
      return {
        lastLog: sourceLogs[0] ?? null,
        consecutiveFailures,
        lastSuccessAt: sourceLogs.find((log) => log.status === "success")?.finishedAt ?? null,
      };
    };

    return {
      property,
      counts: {
        airbnb: rows.filter((row) => row.source === "airbnb").length,
        booking: rows.filter((row) => row.source === "booking").length,
        manual: rows.filter((row) => row.source === "manual").length,
      },
      upcoming: rows.filter((row) => row.endDate > today).length,
      occupiedToday: rows.some((row) => row.startDate <= today && row.endDate > today),
      health: { airbnb: healthFor("airbnb"), booking: healthFor("booking") },
    };
  });
}

export async function getMonthEvents(
  propertyId: string,
  start: ISODate,
  end: ISODate,
): Promise<EventRow[]> {
  const db = getDb();
  return db
    .select()
    .from(events)
    .where(
      and(
        eq(events.propertyId, propertyId),
        eq(events.status, "confirmed"),
        eq(events.isEcho, false),
        lt(events.startDate, end),
        gte(events.endDate, start),
      ),
    )
    .orderBy(events.startDate, events.endDate);
}

export async function getManualBlocks(propertyId: string): Promise<EventRow[]> {
  const db = getDb();
  return db
    .select()
    .from(events)
    .where(
      and(
        eq(events.propertyId, propertyId),
        eq(events.source, "manual"),
        eq(events.status, "confirmed"),
      ),
    )
    .orderBy(asc(events.startDate));
}

export interface ConflictDetail {
  id: string;
  detectedAt: Date;
  airbnb: EventRow | null;
  booking: EventRow | null;
}

export async function getOpenConflicts(propertyId: string): Promise<ConflictDetail[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(conflicts)
    .where(and(eq(conflicts.propertyId, propertyId), isNull(conflicts.resolvedAt)))
    .orderBy(desc(conflicts.detectedAt));

  if (rows.length === 0) return [];
  const eventIds = [...new Set(rows.flatMap((row) => [row.airbnbEventId, row.bookingEventId]))];
  const eventRows = await db.select().from(events).where(inArray(events.id, eventIds));
  const byId = new Map(eventRows.map((row) => [row.id, row]));

  return rows.map((row) => ({
    id: row.id,
    detectedAt: row.detectedAt,
    airbnb: byId.get(row.airbnbEventId) ?? null,
    booking: byId.get(row.bookingEventId) ?? null,
  }));
}

export async function getRecentLogs(propertyId: string, limit = 14): Promise<SyncLog[]> {
  const db = getDb();
  return db
    .select()
    .from(syncLogs)
    .where(eq(syncLogs.propertyId, propertyId))
    .orderBy(desc(syncLogs.startedAt))
    .limit(limit);
}

export async function getEchoReviewEvents(propertyId: string): Promise<EventRow[]> {
  const db = getDb();
  return db
    .select()
    .from(events)
    .where(
      and(
        eq(events.propertyId, propertyId),
        eq(events.status, "confirmed"),
        ne(events.source, "manual"),
        or(eq(events.isEcho, true), eq(events.echoReason, "manual-override")),
      ),
    )
    .orderBy(asc(events.startDate));
}

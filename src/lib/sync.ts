import { and, asc, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import {
  type ISODate,
  formatDateLong,
  formatRange,
  nights,
  overlaps,
} from "@/lib/dates";
import { getDb, usingEmbeddedDatabase } from "@/lib/db";
import { type Property, conflicts, events, properties, syncLogs, syncRuns } from "@/lib/db/schema";
import { getConfig } from "@/lib/env";
import { detectEcho, type PlatformSource } from "@/lib/ics/echo";
import { fetchIcs } from "@/lib/ics/fetch";
import { parseIcs } from "@/lib/ics/parse";
import { notify, resetAlertThrottle } from "@/lib/notify";

export type FeedSource = "airbnb" | "booking";

export interface SourceSyncResult {
  source: FeedSource;
  status: "success" | "error" | "skipped";
  eventsFound: number;
  newEvents: number;
  cancelled: number;
  skippedRecurring: number;
  error?: string;
}

export interface ConflictSummary {
  detected: number;
  resolved: number;
}

export interface PropertySyncResult {
  propertyId: string;
  propertyName: string;
  sources: SourceSyncResult[];
  echoes: number;
  newBookings: number;
  conflicts: ConflictSummary;
}

export interface RunSummary {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  skipped: boolean;
  properties: PropertySyncResult[];
}

const SOURCE_LABEL: Record<FeedSource | "manual", string> = {
  airbnb: "Airbnb",
  booking: "Booking.com",
  manual: "bloqueo manual",
};

function sourceUrl(property: Property, source: FeedSource): string | null {
  return source === "airbnb" ? property.airbnbImportUrl : property.bookingImportUrl;
}

function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: unknown } | null)?.code;
  return (
    /23505|duplicate key|unique constraint/i.test(message) ||
    (typeof code === "string" && /SQLITE_CONSTRAINT_(UNIQUE|PRIMARYKEY)/i.test(code))
  );
}

async function consecutiveFailures(propertyId: string, source: FeedSource): Promise<number> {
  const db = getDb();
  const recent = await db
    .select({ status: syncLogs.status })
    .from(syncLogs)
    .where(and(eq(syncLogs.propertyId, propertyId), eq(syncLogs.source, source)))
    .orderBy(desc(syncLogs.startedAt))
    .limit(25);
  let count = 0;
  for (const row of recent) {
    if (row.status !== "error") break;
    count++;
  }
  return count;
}

async function writeLog(input: {
  propertyId: string;
  source: FeedSource;
  status: "success" | "error" | "skipped";
  startedAt: Date;
  eventsFound: number;
  newEvents: number;
  errorMessage?: string | null;
}): Promise<void> {
  const db = getDb();
  await db.insert(syncLogs).values({
    propertyId: input.propertyId,
    source: input.source,
    status: input.status,
    startedAt: input.startedAt,
    finishedAt: new Date(),
    durationMs: Date.now() - input.startedAt.getTime(),
    eventsFound: input.eventsFound,
    newEvents: input.newEvents,
    errorMessage: input.errorMessage ?? null,
  });
}

/**
 * Ingest a single upstream feed.
 *
 * A failed fetch never cancels anything: only a *successful* fetch that lacks a
 * previously known UID counts as a miss, and the row is cancelled after
 * CANCEL_AFTER_MISSES consecutive misses so one truncated response cannot
 * reopen dates that are still booked.
 */
async function syncSource(
  property: Property,
  source: FeedSource,
  url: string,
  insertedIds: string[],
): Promise<SourceSyncResult> {
  const db = getDb();
  const startedAt = new Date();
  const { cancelAfterMisses, alertAfterFailures, appUrl } = getConfig();

  let parsed;
  try {
    const body = await fetchIcs(url);
    parsed = parseIcs(body, property.timezone);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await writeLog({
      propertyId: property.id,
      source,
      status: "error",
      startedAt,
      eventsFound: 0,
      newEvents: 0,
      errorMessage: message,
    });

    const failures = (await consecutiveFailures(property.id, source)) + 1;
    if (failures === alertAfterFailures || failures % 12 === 0) {
      await notify({
        severity: "error",
        key: `fail:${property.id}:${source}:${failures}`,
        title: `Sincronización con errores · ${SOURCE_LABEL[source]} · ${property.name}`,
        lines: [
          `${failures} fallos consecutivos.`,
          message,
          "Se conservaron los bloqueos existentes; no se liberó ninguna fecha.",
        ],
        url: `${appUrl}/properties/${property.id}`,
      });
    }
    return {
      source,
      status: "error",
      eventsFound: 0,
      newEvents: 0,
      cancelled: 0,
      skippedRecurring: 0,
      error: message,
    };
  }

  const existing = await db
    .select()
    .from(events)
    .where(and(eq(events.propertyId, property.id), eq(events.source, source)));
  const byUid = new Map(existing.filter((row) => row.externalUid).map((row) => [row.externalUid!, row]));

  const upstreamCancelled = new Set(
    parsed.events.filter((event) => event.status === "cancelled").map((event) => event.uid),
  );
  const usable = parsed.events.filter((event) => event.status === "confirmed" && !event.recurring);

  const seen = new Set<string>();
  const now = new Date();
  let newEvents = 0;

  for (const event of usable) {
    seen.add(event.uid);
    const prior = byUid.get(event.uid);

    if (!prior) {
      const inserted = await db
        .insert(events)
        .values({
          propertyId: property.id,
          source,
          externalUid: event.uid,
          startDate: event.startDate,
          endDate: event.endDate,
          summary: event.summary,
          description: event.description,
          status: "confirmed",
          lastSeenAt: now,
        })
        .onConflictDoNothing({
          target: [events.propertyId, events.source, events.externalUid],
        })
        .returning({ id: events.id });
      if (inserted.length > 0) {
        insertedIds.push(inserted[0].id);
        newEvents++;
      }
      continue;
    }

    const reopened = prior.status === "cancelled";
    if (reopened) newEvents++;

    if (
      prior.startDate !== event.startDate ||
      prior.endDate !== event.endDate ||
      prior.summary !== event.summary ||
      prior.description !== event.description ||
      prior.status === "cancelled"
    ) {
      await db
        .update(events)
        .set({
          startDate: event.startDate,
          endDate: event.endDate,
          summary: event.summary,
          description: event.description,
          status: "confirmed",
          cancelledAt: null,
          missedSyncs: 0,
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(eq(events.id, prior.id));
    } else {
      await db
        .update(events)
        .set({ missedSyncs: 0, lastSeenAt: now })
        .where(eq(events.id, prior.id));
    }
  }

  let cancelled = 0;
  for (const row of existing) {
    if (!row.externalUid) continue;
    if (seen.has(row.externalUid)) continue;
    if (row.status === "cancelled") continue;

    const explicit = upstreamCancelled.has(row.externalUid);
    const missed = row.missedSyncs + 1;
    if (explicit || missed >= cancelAfterMisses) {
      await db
        .update(events)
        .set({ status: "cancelled", cancelledAt: now, missedSyncs: missed, updatedAt: now })
        .where(eq(events.id, row.id));
      cancelled++;
      await notify({
        severity: "warning",
        title: `Fechas liberadas · ${property.name}`,
        lines: [
          `El evento de ${SOURCE_LABEL[source]} (${formatRange(row.startDate, row.endDate)}) ya no aparece en el feed de origen.`,
          explicit
            ? "La reserva fue cancelada en el origen."
            : `Faltó en ${missed} sincronizaciones consecutivas.`,
          "Las fechas ya están disponibles en ambas plataformas.",
        ],
        url: `${appUrl}/properties/${property.id}`,
      });
    } else {
      await db.update(events).set({ missedSyncs: missed }).where(eq(events.id, row.id));
    }
  }

  const previousFailures = await consecutiveFailures(property.id, source);
  if (previousFailures > 0) {
    await notify({
      severity: "info",
      key: `recover:${property.id}:${source}`,
      title: `Sincronización recuperada · ${SOURCE_LABEL[source]} · ${property.name}`,
      lines: [
        `El feed vuelve a ser legible después de ${previousFailures} ${
          previousFailures === 1 ? "intento fallido" : "intentos fallidos"
        }.`,
      ],
      url: `${appUrl}/properties/${property.id}`,
    });
  }

  await writeLog({
    propertyId: property.id,
    source,
    status: "success",
    startedAt,
    eventsFound: parsed.events.length,
    newEvents,
  });

  return {
    source,
    status: "success",
    eventsFound: parsed.events.length,
    newEvents,
    cancelled,
    skippedRecurring: parsed.stats.recurring,
  };
}

interface EchoRow {
  id: string;
  source: PlatformSource;
  uid: string | null;
  startDate: ISODate;
  endDate: ISODate;
  summary: string | null;
  description: string | null;
  isEcho: boolean;
  echoReason: string | null;
  firstSeenAt: Date;
}

/**
 * Re-evaluate every confirmed event against the blocks it could be an echo of.
 * Returns the number of rows now flagged as echoes.
 */
async function recomputeEchoes(property: Property): Promise<number> {
  const db = getDb();
  const { icsDomain } = getConfig();

  const rows = await db
    .select({
      id: events.id,
      source: events.source,
      uid: events.externalUid,
      startDate: events.startDate,
      endDate: events.endDate,
      summary: events.summary,
      description: events.description,
      isEcho: events.isEcho,
      echoReason: events.echoReason,
      firstSeenAt: events.firstSeenAt,
    })
    .from(events)
    .where(and(eq(events.propertyId, property.id), eq(events.status, "confirmed")));

  const typed = rows as EchoRow[];
  const verdicts = new Map<string, { isEcho: boolean; reason: string | null }>();

  for (const row of typed) {
    if (row.source === "manual") {
      verdicts.set(row.id, { isEcho: false, reason: null });
      continue;
    }
    // A host decision always outranks the heuristics.
    if (row.echoReason === "manual-override") {
      verdicts.set(row.id, { isEcho: row.isEcho, reason: row.echoReason });
      continue;
    }
    const counterparts = typed
      .filter((other) => other.id !== row.id && other.source !== row.source)
      .map((other) => ({
        source: other.source,
        startDate: other.startDate,
        endDate: other.endDate,
        firstSeenAt: other.firstSeenAt,
      }));
    verdicts.set(
      row.id,
      detectEcho(
        {
          source: row.source,
          uid: row.uid ?? "",
          summary: row.summary,
          description: row.description,
          startDate: row.startDate,
          endDate: row.endDate,
          firstSeenAt: row.firstSeenAt,
        },
        counterparts,
        icsDomain,
      ),
    );
  }

  // Refuse to flag both sides of an exact-range pair. Explicit platform names
  // ("Airbnb (Not available)") are strong evidence and always win; when both
  // sides are only guessed from a generic "closed / not available" summary the
  // record seen later is treated as the echo.
  const byRange = new Map<string, EchoRow[]>();
  for (const row of typed) {
    if (row.echoReason === "manual-override") continue;
    if (verdicts.get(row.id)?.isEcho !== true) continue;
    const key = `${row.startDate}|${row.endDate}`;
    const group = byRange.get(key) ?? [];
    group.push(row);
    byRange.set(key, group);
  }
  for (const group of byRange.values()) {
    if (group.length < 2) continue;
    const strong = group.filter((row) => verdicts.get(row.id)?.reason === "platform-summary");
    const weak = group.filter((row) => verdicts.get(row.id)?.reason === "unavailable-block");
    if (strong.length > 0) {
      for (const row of weak) verdicts.set(row.id, { isEcho: false, reason: null });
      continue;
    }
    if (weak.length === group.length) {
      const sorted = [...group].sort((a, b) => a.firstSeenAt.getTime() - b.firstSeenAt.getTime());
      for (const row of sorted.slice(0, -1)) verdicts.set(row.id, { isEcho: false, reason: null });
    }
  }

  let echoCount = 0;
  for (const row of typed) {
    if (row.echoReason === "manual-override") continue;
    const verdict = verdicts.get(row.id);
    if (!verdict) continue;
    if (verdict.isEcho) echoCount++;
    if (verdict.isEcho !== row.isEcho || verdict.reason !== row.echoReason) {
      await db
        .update(events)
        .set({ isEcho: verdict.isEcho, echoReason: verdict.reason })
        .where(eq(events.id, row.id));
    }
  }
  return echoCount;
}

async function detectConflicts(property: Property): Promise<ConflictSummary> {
  const db = getDb();
  const { appUrl } = getConfig();

  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.propertyId, property.id),
        eq(events.status, "confirmed"),
        eq(events.isEcho, false),
      ),
    );

  const airbnbEvents = rows.filter((row) => row.source === "airbnb");
  const bookingEvents = rows.filter((row) => row.source === "booking");

  const open = await db
    .select()
    .from(conflicts)
    .where(and(eq(conflicts.propertyId, property.id), isNull(conflicts.resolvedAt)));
  const openKeys = new Set(open.map((row) => `${row.airbnbEventId}|${row.bookingEventId}`));

  const activeKeys = new Set<string>();
  let detected = 0;

  for (const airbnbEvent of airbnbEvents) {
    for (const bookingEvent of bookingEvents) {
      if (
        !overlaps(
          airbnbEvent.startDate,
          airbnbEvent.endDate,
          bookingEvent.startDate,
          bookingEvent.endDate,
        )
      ) {
        continue;
      }
      const key = `${airbnbEvent.id}|${bookingEvent.id}`;
      activeKeys.add(key);
      if (openKeys.has(key)) continue;

      await db
        .insert(conflicts)
        .values({
          propertyId: property.id,
          airbnbEventId: airbnbEvent.id,
          bookingEventId: bookingEvent.id,
        })
        .onConflictDoUpdate({
          target: [conflicts.airbnbEventId, conflicts.bookingEventId],
          set: { resolvedAt: null, notifiedAt: new Date() },
        });
      detected++;

      const overlapStart =
        airbnbEvent.startDate > bookingEvent.startDate ? airbnbEvent.startDate : bookingEvent.startDate;
      const overlapEnd =
        airbnbEvent.endDate < bookingEvent.endDate ? airbnbEvent.endDate : bookingEvent.endDate;

      await notify({
        severity: "error",
        key: `conflict:${airbnbEvent.id}:${bookingEvent.id}`,
        title: `Doble reserva · ${property.name}`,
        lines: [
          `Airbnb: ${formatRange(airbnbEvent.startDate, airbnbEvent.endDate)}`,
          `Booking.com: ${formatRange(bookingEvent.startDate, bookingEvent.endDate)}`,
          `Noches superpuestas: ${formatDateLong(overlapStart)} → ${formatDateLong(overlapEnd)}`,
          "Ambas reservas deben respetarse. Contactá al huésped que reservó más tarde.",
        ],
        url: `${appUrl}/properties/${property.id}`,
      });
    }
  }

  let resolved = 0;
  for (const conflict of open) {
    const key = `${conflict.airbnbEventId}|${conflict.bookingEventId}`;
    if (activeKeys.has(key)) continue;
    await db
      .update(conflicts)
      .set({ resolvedAt: new Date() })
      .where(eq(conflicts.id, conflict.id));
    resolved++;
  }

  return { detected, resolved };
}

export async function syncProperty(property: Property): Promise<PropertySyncResult> {
  const db = getDb();
  const { appUrl } = getConfig();
  const insertedIds: string[] = [];
  const sources: SourceSyncResult[] = [];

  for (const source of ["airbnb", "booking"] as const) {
    const url = sourceUrl(property, source);
    if (!url) {
      sources.push({
        source,
        status: "skipped",
        eventsFound: 0,
        newEvents: 0,
        cancelled: 0,
        skippedRecurring: 0,
        error: "No se configuró una URL de importación",
      });
      continue;
    }
    sources.push(await syncSource(property, source, url, insertedIds));
  }

  const anySuccess = sources.some((result) => result.status === "success");
  const echoes = anySuccess ? await recomputeEchoes(property) : 0;

  let newBookings = 0;
  if (insertedIds.length > 0) {
    const rows = await db
      .select()
      .from(events)
      .where(and(inArray(events.id, insertedIds), eq(events.status, "confirmed"), eq(events.isEcho, false)));
    newBookings = rows.length;
    for (const row of rows) {
      if (row.source === "manual") continue;
      await notify({
        severity: "info",
        key: `new:${row.id}`,
        title: `Nueva reserva de ${SOURCE_LABEL[row.source]} · ${property.name}`,
        lines: [
          `${formatDateLong(row.startDate)} → ${formatDateLong(row.endDate)}`,
          `${nights(row.startDate, row.endDate)} ${
            nights(row.startDate, row.endDate) === 1 ? "noche" : "noches"
          }`,
          "Ya se publicó en el feed de la otra plataforma; aparecerá en su próxima actualización.",
        ],
        url: `${appUrl}/properties/${property.id}`,
      });
    }
  }

  const conflictSummary = await detectConflicts(property);

  return {
    propertyId: property.id,
    propertyName: property.name,
    sources,
    echoes,
    newBookings,
    conflicts: conflictSummary,
  };
}

export async function syncPropertyById(propertyId: string): Promise<PropertySyncResult | null> {
  const db = getDb();
  const [property] = await db.select().from(properties).where(eq(properties.id, propertyId)).limit(1);
  if (!property) return null;
  return syncProperty(property);
}

export async function runSync(): Promise<RunSummary> {
  const db = getDb();
  const startedAt = new Date();
  const { appUrl } = getConfig();
  resetAlertThrottle();

  // Recover runs that never finished (function timeout, deploy, crash).
  await db
    .update(syncRuns)
    .set({ status: "error", finishedAt: new Date() })
    .where(and(eq(syncRuns.status, "running"), lt(syncRuns.startedAt, new Date(Date.now() - 10 * 60_000))));

  let runId: string;
  try {
    const [created] = await db.insert(syncRuns).values({ status: "running" }).returning({ id: syncRuns.id });
    runId = created.id;
  } catch (error) {
    if (isUniqueViolation(error)) {
      return {
        startedAt: startedAt.toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
        skipped: true,
        properties: [],
      };
    }
    throw error;
  }

  const results: PropertySyncResult[] = [];
  let failed = false;

  try {
    const active = await db
      .select()
      .from(properties)
      .where(eq(properties.isActive, true))
      .orderBy(asc(properties.createdAt));

    // Network-bound work: a few properties in flight keeps the cron inside the
    // platform function timeout. The embedded database is single-connection, so
    // stay sequential there.
    const limit = usingEmbeddedDatabase() ? 1 : 3;
    const collected = new Array<PropertySyncResult>(active.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < active.length) {
        const index = cursor++;
        const property = active[index];
        try {
          collected[index] = await syncProperty(property);
        } catch (error) {
          failed = true;
          const message = error instanceof Error ? error.message : String(error);
          console.error(`[sync] property ${property.id} failed`, error);
          collected[index] = {
            propertyId: property.id,
            propertyName: property.name,
            sources: [],
            echoes: 0,
            newBookings: 0,
            conflicts: { detected: 0, resolved: 0 },
          };
          await notify({
            severity: "error",
            title: `Error en la sincronización · ${property.name}`,
            lines: [message],
            url: `${appUrl}/properties/${property.id}`,
          });
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(limit, active.length) }, () => worker()));
    results.push(...collected);

    const finishedAt = new Date();
    const summary: RunSummary = {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      skipped: false,
      properties: results,
    };

    const anySourceError = results.some((result) => result.sources.some((source) => source.status === "error"));
    await db
      .update(syncRuns)
      .set({ status: failed || anySourceError ? "error" : "success", finishedAt, summary })
      .where(eq(syncRuns.id, runId));

    return summary;
  } catch (error) {
    await db
      .update(syncRuns)
      .set({ status: "error", finishedAt: new Date() })
      .where(eq(syncRuns.id, runId));
    throw error;
  }
}

/** Latest full-run status, used by /api/health and the dashboard header. */
export async function lastRun() {
  const db = getDb();
  const [row] = await db.select().from(syncRuns).orderBy(desc(syncRuns.startedAt)).limit(1);
  return row ?? null;
}

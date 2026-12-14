import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const uuid = () => crypto.randomUUID();
const now = () => new Date();

export const properties = sqliteTable("properties", {
  id: text("id")
    .primaryKey()
    .$defaultFn(uuid),
  name: text("name").notNull(),
  /** IANA timezone used to resolve date-times in upstream feeds. */
  timezone: text("timezone").notNull().default("Europe/Madrid"),
  airbnbImportUrl: text("airbnb_import_url"),
  bookingImportUrl: text("booking_import_url"),
  /** Secret segment of the published feed URLs; rotatable. */
  feedToken: text("feed_token").notNull().unique(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(now),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(now),
});

export const events = sqliteTable(
  "events",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(uuid),
    propertyId: text("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["airbnb", "booking", "manual"] }).notNull(),
    /** UID from the upstream feed. Null for manual blocks. */
    externalUid: text("external_uid"),
    /** Check-in / first blocked day, inclusive. */
    startDate: text("start_date").notNull(),
    /** Check-out / first free day, exclusive. */
    endDate: text("end_date").notNull(),
    summary: text("summary"),
    /**
     * Upstream DESCRIPTION, kept only for echo detection (our own feeds embed a
     * marker there). Never rendered in the dashboard and never re-published.
     */
    description: text("description"),
    status: text("status", { enum: ["confirmed", "cancelled"] })
      .notNull()
      .default("confirmed"),
    /**
     * True when the event is actually one of our own published blocks that a
     * platform re-exported. Echoes are stored for observability but are never
     * published again and never take part in conflict detection.
     */
    isEcho: integer("is_echo", { mode: "boolean" }).notNull().default(false),
    echoReason: text("echo_reason"),
    /** Consecutive successful syncs in which the event was absent upstream. */
    missedSyncs: integer("missed_syncs").notNull().default(0),
    firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull().$defaultFn(now),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(now),
  },
  (t) => [
    uniqueIndex("events_source_uid_unique").on(t.propertyId, t.source, t.externalUid),
    index("events_property_dates_idx").on(t.propertyId, t.startDate, t.endDate),
    index("events_property_status_idx").on(t.propertyId, t.status),
  ],
);

export const syncLogs = sqliteTable(
  "sync_logs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(uuid),
    propertyId: text("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["airbnb", "booking", "manual"] }).notNull(),
    status: text("status", { enum: ["success", "error", "skipped"] }).notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }).notNull().$defaultFn(now),
    durationMs: integer("duration_ms").notNull().default(0),
    eventsFound: integer("events_found").notNull().default(0),
    newEvents: integer("new_events").notNull().default(0),
    errorMessage: text("error_message"),
  },
  (t) => [index("sync_logs_property_started_idx").on(t.propertyId, t.startedAt)],
);

export const syncRuns = sqliteTable(
  "sync_runs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(uuid),
    status: text("status", { enum: ["running", "success", "error"] })
      .notNull()
      .default("running"),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull().$defaultFn(now),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
    summary: text("summary", { mode: "json" }).$type<unknown>(),
  },
  (t) => [
    // At most one run may be "running" at a time: a cheap, portable mutex that
    // keeps overlapping cron invocations from double-processing feeds.
    uniqueIndex("sync_runs_single_running").on(t.status).where(sql`status = 'running'`),
  ],
);

export const conflicts = sqliteTable(
  "conflicts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(uuid),
    propertyId: text("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    airbnbEventId: text("airbnb_event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    bookingEventId: text("booking_event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    detectedAt: integer("detected_at", { mode: "timestamp_ms" }).notNull().$defaultFn(now),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
    notifiedAt: integer("notified_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("conflicts_pair_unique").on(t.airbnbEventId, t.bookingEventId),
    index("conflicts_property_open_idx").on(t.propertyId, t.resolvedAt),
  ],
);

export type Property = typeof properties.$inferSelect;
export type NewProperty = typeof properties.$inferInsert;
export type EventRow = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type SyncLog = typeof syncLogs.$inferSelect;
export type Conflict = typeof conflicts.$inferSelect;

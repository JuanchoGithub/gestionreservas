import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const eventSource = pgEnum("event_source", ["airbnb", "booking", "manual"]);
export const eventStatus = pgEnum("event_status", ["confirmed", "cancelled"]);
export const syncStatus = pgEnum("sync_status", ["success", "error", "skipped"]);
export const syncRunStatus = pgEnum("sync_run_status", ["running", "success", "error"]);

export const properties = pgTable("properties", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** IANA timezone used to resolve date-times in upstream feeds. */
  timezone: text("timezone").notNull().default("Europe/Madrid"),
  airbnbImportUrl: text("airbnb_import_url"),
  bookingImportUrl: text("booking_import_url"),
  /** Secret segment of the published feed URLs; rotatable. */
  feedToken: text("feed_token").notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    source: eventSource("source").notNull(),
    /** UID from the upstream feed. Null for manual blocks. */
    externalUid: text("external_uid"),
    /** Check-in / first blocked day, inclusive. */
    startDate: date("start_date", { mode: "string" }).notNull(),
    /** Check-out / first free day, exclusive. */
    endDate: date("end_date", { mode: "string" }).notNull(),
    summary: text("summary"),
    /**
     * Upstream DESCRIPTION, kept only for echo detection (our own feeds embed a
     * marker there). Never rendered in the dashboard and never re-published.
     */
    description: text("description"),
    status: eventStatus("status").notNull().default("confirmed"),
    /**
     * True when the event is actually one of our own published blocks that a
     * platform re-exported. Echoes are stored for observability but are never
     * published again and never take part in conflict detection.
     */
    isEcho: boolean("is_echo").notNull().default(false),
    echoReason: text("echo_reason"),
    /** Consecutive successful syncs in which the event was absent upstream. */
    missedSyncs: integer("missed_syncs").notNull().default(0),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("events_source_uid_unique").on(t.propertyId, t.source, t.externalUid),
    index("events_property_dates_idx").on(t.propertyId, t.startDate, t.endDate),
    index("events_property_status_idx").on(t.propertyId, t.status),
  ],
);

export const syncLogs = pgTable(
  "sync_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    source: eventSource("source").notNull(),
    status: syncStatus("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull().defaultNow(),
    durationMs: integer("duration_ms").notNull().default(0),
    eventsFound: integer("events_found").notNull().default(0),
    newEvents: integer("new_events").notNull().default(0),
    errorMessage: text("error_message"),
  },
  (t) => [index("sync_logs_property_started_idx").on(t.propertyId, t.startedAt)],
);

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: syncRunStatus("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    summary: jsonb("summary"),
  },
  (t) => [
    // At most one run may be "running" at a time: a cheap, portable mutex that
    // keeps overlapping cron invocations from double-processing feeds.
    uniqueIndex("sync_runs_single_running").on(t.status).where(sql`status = 'running'`),
  ],
);

export const conflicts = pgTable(
  "conflicts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    airbnbEventId: uuid("airbnb_event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    bookingEventId: uuid("booking_event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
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

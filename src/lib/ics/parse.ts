import { createHash } from "node:crypto";
import {
  type ISODate,
  addDays,
  isValidISODate,
  isoDateInTimeZone,
  isoDateUTC,
  toEpochDay,
} from "@/lib/dates";

/**
 * Minimal, deterministic RFC 5545 reader.
 *
 * We deliberately do not use a generic iCalendar library: the ones available
 * coerce `VALUE=DATE` properties through the *process* timezone, which shifts
 * block boundaries by a day when the server runs in UTC. Dates here are kept as
 * calendar dates from the moment the feed is parsed.
 */

export type EventStatus = "confirmed" | "cancelled";

export interface ParsedEvent {
  uid: string;
  startDate: ISODate;
  endDate: ISODate;
  summary: string | null;
  description: string | null;
  status: EventStatus;
  recurring: boolean;
}

export interface ParseStats {
  total: number;
  cancelled: number;
  recurring: number;
  skipped: number;
}

export interface ParseResult {
  events: ParsedEvent[];
  stats: ParseStats;
}

interface RawProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Longer stays than this are treated as a malformed feed, not a booking. */
const MAX_NIGHTS = 730;

export function unfoldIcs(input: string): string[] {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const unfolded = normalized.replace(/\n[ \t]/g, "");
  return unfolded.split("\n");
}

function splitOutsideQuotes(input: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of input) {
    if (char === '"') quoted = !quoted;
    if (char === separator && !quoted) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

export function parsePropertyLine(line: string): RawProperty | null {
  let quoted = false;
  let splitAt = -1;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') quoted = !quoted;
    else if (char === ":" && !quoted) {
      splitAt = i;
      break;
    }
  }
  if (splitAt <= 0) return null;

  const [rawName, ...rawParams] = splitOutsideQuotes(line.slice(0, splitAt), ";");
  const name = rawName.trim().toUpperCase();
  if (!name) return null;

  const params: Record<string, string> = {};
  for (const rawParam of rawParams) {
    const eq = rawParam.indexOf("=");
    if (eq <= 0) continue;
    const key = rawParam.slice(0, eq).trim().toUpperCase();
    const value = rawParam.slice(eq + 1).trim().replace(/^"|"$/g, "");
    params[key] = value;
  }

  return { name, params, value: line.slice(splitAt + 1) };
}

export function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

const DATE_VALUE = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/;

interface ResolvedDate {
  date: ISODate;
  time: boolean;
}

/**
 * Resolve an iCalendar date/date-time property to a calendar date.
 *
 * - `VALUE=DATE` (and any `YYYYMMDD`) is already a calendar date.
 * - Naive date-times carry a wall clock that is already local to the calendar,
 *   so the literal date part is the answer.
 * - UTC date-times are converted into the calendar's timezone, except at
 *   exactly 00:00:00Z, which exporters routinely use as a "whole day" marker;
 *   converting those would shift the boundary in negative-offset zones.
 */
export function resolveIcsDate(property: RawProperty, timezone: string): ResolvedDate | null {
  const match = DATE_VALUE.exec(property.value.trim());
  if (!match) return null;

  const [, y, m, d, hh, mm, ss, zulu] = match;
  const literal = `${y}-${m}-${d}`;
  if (!isValidISODate(literal)) return null;

  const hasTime = hh !== undefined;
  if (!hasTime) return { date: literal, time: false };

  if (!zulu) return { date: literal, time: true };

  const instant = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss)));
  if (Number.isNaN(instant.getTime())) return null;

  const isMidnightUtc = hh === "00" && mm === "00" && ss === "00";
  return { date: isMidnightUtc ? isoDateUTC(instant) : isoDateInTimeZone(instant, timezone), time: true };
}

function parseDuration(value: string): number | null {
  const match = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i.exec(value.trim());
  if (!match) return null;
  const [, weeks, days, hours, minutes] = match;
  const nights = Number(weeks ?? 0) * 7 + Number(days ?? 0) + (Number(hours ?? 0) + Number(minutes ?? 0) / 60) / 24;
  return nights > 0 ? Math.ceil(nights) : null;
}

function syntheticUid(summary: string | null, startDate: ISODate, endDate: ISODate): string {
  const digest = createHash("sha1")
    .update(`${summary ?? ""}|${startDate}|${endDate}`)
    .digest("hex")
    .slice(0, 16);
  return `synth-${digest}`;
}

export function parseIcs(input: string, timezone = "UTC"): ParseResult {
  const stats: ParseStats = { total: 0, cancelled: 0, recurring: 0, skipped: 0 };
  const byUid = new Map<string, ParsedEvent>();
  const lines = unfoldIcs(input);

  let current: Map<string, RawProperty> | null = null;
  let depth = 0;

  const flush = () => {
    if (!current) return;
    const props = current;
    current = null;
    stats.total++;

    const startProp = props.get("DTSTART");
    if (!startProp) {
      stats.skipped++;
      return;
    }

    const start = resolveIcsDate(startProp, timezone);
    if (!start) {
      stats.skipped++;
      return;
    }

    let endDate: ISODate | null = null;
    const endProp = props.get("DTEND");
    if (endProp) {
      endDate = resolveIcsDate(endProp, timezone)?.date ?? null;
    } else {
      const durationProp = props.get("DURATION");
      const nightsFromDuration = durationProp ? parseDuration(durationProp.value) : null;
      if (nightsFromDuration) endDate = addDays(start.date, nightsFromDuration);
    }
    if (!endDate) endDate = addDays(start.date, 1);

    if (endDate <= start.date || toEpochDay(endDate) - toEpochDay(start.date) > MAX_NIGHTS) {
      stats.skipped++;
      return;
    }

    const statusValue = (props.get("STATUS")?.value ?? "").trim().toUpperCase();
    const status: EventStatus = statusValue === "CANCELLED" || statusValue === "CANCELED" ? "cancelled" : "confirmed";
    const recurring = props.has("RRULE") && !props.has("RECURRENCE-ID");
    if (recurring) stats.recurring++;
    if (status === "cancelled") stats.cancelled++;

    const summary = props.get("SUMMARY") ? unescapeIcsText(props.get("SUMMARY")!.value).trim() || null : null;
    const description = props.get("DESCRIPTION") ? unescapeIcsText(props.get("DESCRIPTION")!.value).trim() || null : null;
    const uid = (props.get("UID")?.value ?? "").trim().slice(0, 512) || syntheticUid(summary, start.date, endDate);

    byUid.set(uid, { uid, startDate: start.date, endDate, summary, description, status, recurring });
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line) continue;

    if (/^BEGIN:/i.test(line)) {
      depth++;
      if (/^BEGIN:VEVENT$/i.test(line)) current = new Map();
      continue;
    }
    if (/^END:/i.test(line)) {
      if (/^END:VEVENT$/i.test(line) && current) flush();
      depth = Math.max(0, depth - 1);
      continue;
    }
    // Event-level properties sit exactly one component below VCALENDAR.
    // Anything deeper (VALARM, nested components) is ignored.
    if (!current || depth !== 2) continue;

    const property = parsePropertyLine(line);
    if (!property) continue;
    // Keep the first occurrence of singleton properties (DTSTART etc.).
    if (!current.has(property.name)) current.set(property.name, property);
  }

  return { events: [...byUid.values()], stats };
}

/** True when the payload looks like a real calendar rather than an HTML error page. */
export function looksLikeIcs(body: string): boolean {
  return /BEGIN:VCALENDAR/i.test(body) && /END:VCALENDAR/i.test(body);
}

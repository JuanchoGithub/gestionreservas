import type { ISODate } from "@/lib/dates";

/**
 * Deterministic RFC 5545 writer.
 *
 * Output is byte-stable for a given set of events. That matters: platforms
 * re-download a feed every few hours and some of them rebuild their own export
 * whenever the payload changes, which re-triggers the echo loops we are trying
 * to avoid.
 */

export interface FeedEvent {
  /** Stable UID. Platforms may keep it verbatim in their own export. */
  uid: string;
  startDate: ISODate;
  endDate: ISODate;
  summary: string;
  description?: string | null;
  /** Used for DTSTAMP / LAST-MODIFIED; keeps output stable per revision. */
  stamp?: Date;
}

export interface FeedOptions {
  name: string;
  timezone: string;
  events: FeedEvent[];
  refreshMinutes?: number;
  /** "PUBLISH" is what read-only subscription feeds use. */
  method?: "PUBLISH" | "REQUEST";
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold a content line to 74 octets of payload (75 with the leading space on
 * continuation lines), never splitting a UTF-8 sequence.
 */
function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const chunks: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 74) {
      chunks.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  chunks.push(current);
  return chunks.join("\r\n ");
}

function utcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

const SUMMARY_BY_KIND = {
  booking: "Reservado (Booking.com)",
  airbnb: "Reservado (Airbnb)",
  manual: "Bloqueado (anfitrión)",
} as const;

export function feedSummary(source: keyof typeof SUMMARY_BY_KIND): string {
  return SUMMARY_BY_KIND[source];
}

export function buildFeed(options: FeedOptions): string {
  const { name, timezone, events, refreshMinutes = 5, method = "PUBLISH" } = options;
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//GestionReservas//Sincronización de disponibilidad//ES",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    `X-WR-CALNAME:${escapeText(name)}`,
    `X-WR-TIMEZONE:${timezone}`,
    `X-PUBLISHED-TTL:PT${refreshMinutes}M`,
    `REFRESH-INTERVAL;VALUE=DURATION:PT${refreshMinutes}M`,
  ];

  for (const event of events) {
    const stamp = utcStamp(event.stamp ?? new Date());
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${event.startDate.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${event.endDate.replace(/-/g, "")}`,
      "SEQUENCE:0",
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      `SUMMARY:${escapeText(event.summary)}`,
    );
    if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    lines.push(`LAST-MODIFIED:${stamp}`, "END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

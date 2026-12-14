/**
 * Calendar-date helpers.
 *
 * Every date handled by the domain is a plain `YYYY-MM-DD` string ("calendar
 * date"), never a timestamp. A booking's `endDate` is the checkout day and is
 * ALWAYS exclusive: a stay from 2026-01-10 to 2026-01-13 blocks the nights of
 * the 10th, 11th and 12th, leaving the 13th free for a new check-in.
 */

import { APP_LOCALE } from "@/lib/i18n";

export type ISODate = string;

const DAY_MS = 86_400_000;
const formatterCache = new Map<string, Intl.DateTimeFormat>();

export function isValidISODate(value: unknown): value is ISODate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat(APP_LOCALE, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function formatter(tz: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatterCache.set(tz, fmt);
  }
  return fmt;
}

/** Calendar date of an instant as observed in `tz`. */
export function isoDateInTimeZone(date: Date, tz: string): ISODate {
  const parts = formatter(tz).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Calendar date of the UTC wall clock of an instant. */
export function isoDateUTC(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

export function todayInTimeZone(tz: string, now: Date = new Date()): ISODate {
  return isoDateInTimeZone(now, tz);
}

export function toEpochDay(iso: ISODate): number {
  return Math.floor(Date.parse(`${iso}T00:00:00.000Z`) / DAY_MS);
}

export function fromEpochDay(epochDay: number): ISODate {
  return new Date(epochDay * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(iso: ISODate, days: number): ISODate {
  return fromEpochDay(toEpochDay(iso) + days);
}

/** Whole nights between two dates (b - a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return toEpochDay(b) - toEpochDay(a);
}

/** Half-open interval intersection: [aStart, aEnd) vs [bStart, bEnd). */
export function overlaps(aStart: ISODate, aEnd: ISODate, bStart: ISODate, bEnd: ISODate): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function nights(start: ISODate, end: ISODate): number {
  return Math.max(0, diffDays(start, end));
}

export function weekdayIndex(iso: ISODate): number {
  // 0 = Monday ... 6 = Sunday
  return (new Date(`${iso}T00:00:00.000Z`).getUTCDay() + 6) % 7;
}

export function monthStart(year: number, month: number): ISODate {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthEnd(year: number, month: number): ISODate {
  return `${year}-${String(month).padStart(2, "0")}-${String(daysInMonth(year, month)).padStart(2, "0")}`;
}

/** First day of the next month; handy as an exclusive range end. */
export function nextMonthStart(year: number, month: number): ISODate {
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Weeks (Monday-first) covering the month, padded with adjacent-month days. */
export function buildMonthGrid(year: number, month: number): ISODate[][] {
  const first = monthStart(year, month);
  const gridStart = addDays(first, -weekdayIndex(first));
  const last = monthEnd(year, month);
  const totalDays = diffDays(gridStart, last) + 1;
  const weeks: ISODate[][] = [];
  const weekCount = Math.ceil(totalDays / 7);
  for (let w = 0; w < weekCount; w++) {
    const week: ISODate[] = [];
    for (let d = 0; d < 7; d++) week.push(addDays(gridStart, w * 7 + d));
    weeks.push(week);
  }
  return weeks;
}

export function parseMonthParam(
  value: string | string[] | undefined,
  tz: string,
): { year: number; month: number } {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && /^\d{4}-\d{2}$/.test(raw)) {
    const year = Number(raw.slice(0, 4));
    const month = Number(raw.slice(5, 7));
    if (month >= 1 && month <= 12) return { year, month };
  }
  const today = todayInTimeZone(tz);
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

export function monthLabel(year: number, month: number): string {
  const monthName = MONTHS[month - 1];
  return `${monthName.charAt(0).toUpperCase()}${monthName.slice(1)} de ${year}`;
}

const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export function formatDateShort(iso: ISODate): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]}`;
}

export function formatDateLong(iso: ISODate): string {
  return `${Number(iso.slice(8, 10))} de ${MONTHS[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
}

export function formatRange(start: ISODate, end: ISODate): string {
  if (start === end) return formatDateShort(start);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  if (sameMonth) {
    return `${Number(start.slice(8, 10))}–${Number(end.slice(8, 10))} ${MONTHS_SHORT[Number(start.slice(5, 7)) - 1]}`;
  }
  return `${formatDateShort(start)} – ${formatDateShort(end)}`;
}

export function formatTimestamp(value: Date | string | null | undefined): string {
  if (!value) return "nunca";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "nunca";
  return new Intl.DateTimeFormat(APP_LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date) + " UTC";
}

export function relativeTime(value: Date | string | null | undefined, now: Date = new Date()): string {
  if (!value) return "nunca";
  const date = typeof value === "string" ? new Date(value) : value;
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  const rtf = new Intl.RelativeTimeFormat(APP_LOCALE, { numeric: "auto" });
  if (abs < 60) return rtf.format(seconds, "second");
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), "hour");
  return rtf.format(Math.round(seconds / 86_400), "day");
}

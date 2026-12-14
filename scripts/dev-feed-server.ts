import { createServer } from "node:http";
import { addDays, todayInTimeZone } from "../src/lib/dates";

/**
 * Local stand-in for Airbnb and Booking.com iCal exports.
 *
 *   npm run feed-server
 *   npm run seed -- --fixtures
 *
 * It intentionally includes the awkward cases: a block that Airbnb mirrors
 * from Booking.com, a Booking block mirrored from Airbnb, and two reservations
 * that do not overlap yet.
 */
const today = todayInTimeZone("Europe/Madrid");
const d = (offset: number) => addDays(today, offset);

function ics(name: string, events: Array<{ uid: string; start: string; end: string; summary: string }>): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//local fixture//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${name}`,
    "X-WR-TIMEZONE:Europe/Madrid",
  ];
  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
      `DTSTART;VALUE=DATE:${event.start.replace(/-/g, "")}`,
      `DTEND;VALUE=DATE:${event.end.replace(/-/g, "")}`,
      `SUMMARY:${event.summary}`,
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

const airbnb = ics("Airbnb", [
  { uid: "airbnb-res-1@airbnb.com", start: d(5), end: d(9), summary: "Reserved - Ana" },
  { uid: "booking-origin-1@booking.com", start: d(12), end: d(15), summary: "Reserved (Booking.com)" },
]);

const booking = ics("Booking.com", [
  { uid: "ical-import-airbnb-res-1", start: d(5), end: d(9), summary: "Airbnb (Not available)" },
  { uid: "booking-res-1@booking.com", start: d(12), end: d(15), summary: "CLOSED - Not available" },
  { uid: "booking-res-2@booking.com", start: d(20), end: d(23), summary: "Guest reservation" },
]);

createServer((request, response) => {
  if (request.url === "/airbnb.ics") {
    response.writeHead(200, { "content-type": "text/calendar; charset=utf-8" });
    response.end(airbnb);
    return;
  }
  if (request.url === "/booking.ics") {
    response.writeHead(200, { "content-type": "text/calendar; charset=utf-8" });
    response.end(booking);
    return;
  }
  if (request.url === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(
      `<h1>Fixture feeds</h1><ul><li><a href="/airbnb.ics">/airbnb.ics</a></li><li><a href="/booking.ics">/booking.ics</a></li></ul>`,
    );
    return;
  }
  response.writeHead(404).end("not found");
}).listen(4010, () => {
  console.log("Fixture feeds on http://localhost:4010");
  console.log("  Airbnb:  http://localhost:4010/airbnb.ics");
  console.log("  Booking: http://localhost:4010/booking.ics");
});

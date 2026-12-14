import { describe, expect, it } from "vitest";
import { buildFeed } from "@/lib/ics/generate";
import { looksLikeIcs, parseIcs } from "@/lib/ics/parse";

const wrap = (body: string) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", body, "END:VCALENDAR"].join("\r\n");

describe("iCalendar parsing", () => {
  it("reads all-day events as plain calendar dates", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:air-1",
        "DTSTART;VALUE=DATE:20270110",
        "DTEND;VALUE=DATE:20270113",
        "SUMMARY:Reserved - Ana",
        "END:VEVENT",
      ].join("\r\n"),
    );
    const { events } = parseIcs(feed, "Europe/Madrid");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      uid: "air-1",
      startDate: "2027-01-10",
      endDate: "2027-01-13",
      summary: "Reserved - Ana",
      status: "confirmed",
    });
  });

  it("keeps naive local date-times on their literal date", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:timed-1",
        "DTSTART;TZID=Europe/Madrid:20270110T150000",
        "DTEND;TZID=Europe/Madrid:20270113T110000",
        "SUMMARY:Reserved",
        "END:VEVENT",
      ].join("\r\n"),
    );
    const [event] = parseIcs(feed, "Europe/Madrid").events;
    expect(event.startDate).toBe("2027-01-10");
    expect(event.endDate).toBe("2027-01-13");
  });

  it("converts UTC date-times into the property timezone", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:utc-1",
        "DTSTART:20270110T230000Z",
        "DTEND:20270111T230000Z",
        "SUMMARY:Reserved",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(parseIcs(feed, "Asia/Tokyo").events[0].startDate).toBe("2027-01-11");
    expect(parseIcs(feed, "America/New_York").events[0].startDate).toBe("2027-01-10");
  });

  it("treats midnight UTC as a whole-day marker, not an instant", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:midnight-1",
        "DTSTART:20270110T000000Z",
        "DTEND:20270113T000000Z",
        "SUMMARY:Reserved",
        "END:VEVENT",
      ].join("\r\n"),
    );
    const [event] = parseIcs(feed, "America/New_York").events;
    expect(event.startDate).toBe("2027-01-10");
    expect(event.endDate).toBe("2027-01-13");
  });

  it("unfolds long lines and unescapes text", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:folded-1",
        "DTSTART;VALUE=DATE:20270110",
        "DTEND;VALUE=DATE:20270111",
        "SUMMARY:Reserved\\, Ana\\; apartment 2 with a very long summa",
        " ry that was folded across two physical lines",
        "END:VEVENT",
      ].join("\r\n"),
    );
    const [event] = parseIcs(feed).events;
    expect(event.summary).toBe(
      "Reserved, Ana; apartment 2 with a very long summary that was folded across two physical lines",
    );
  });

  it("ignores nested components such as VALARM", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:alarm-1",
        "DTSTART;VALUE=DATE:20270110",
        "DTEND;VALUE=DATE:20270111",
        "SUMMARY:Reserved",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "SUMMARY:Reminder",
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(parseIcs(feed).events[0].summary).toBe("Reserved");
  });

  it("falls back to DURATION and to a single night", () => {
    const withDuration = wrap(
      [
        "BEGIN:VEVENT",
        "UID:dur-1",
        "DTSTART;VALUE=DATE:20270110",
        "DURATION:P3D",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:dur-2",
        "DTSTART;VALUE=DATE:20270201",
        "END:VEVENT",
      ].join("\r\n"),
    );
    const events = parseIcs(withDuration).events;
    expect(events.find((e) => e.uid === "dur-1")?.endDate).toBe("2027-01-13");
    expect(events.find((e) => e.uid === "dur-2")?.endDate).toBe("2027-02-02");
  });

  it("returns cancelled events so the caller can reopen dates", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:cancel-1",
        "DTSTART;VALUE=DATE:20270110",
        "DTEND;VALUE=DATE:20270111",
        "STATUS:CANCELLED",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(parseIcs(feed).events[0].status).toBe("cancelled");
  });

  it("skips events without a usable DTSTART and inverts bad ranges", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:no-start",
        "DTEND;VALUE=DATE:20270111",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:inverted",
        "DTSTART;VALUE=DATE:20270112",
        "DTEND;VALUE=DATE:20270110",
        "END:VEVENT",
      ].join("\r\n"),
    );
    const result = parseIcs(feed);
    expect(result.events).toHaveLength(0);
    expect(result.stats.skipped).toBe(2);
  });

  it("synthesises a stable uid when the feed omits one", () => {
    const body = [
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20270110",
      "DTEND;VALUE=DATE:20270113",
      "SUMMARY:Reserved",
      "END:VEVENT",
    ].join("\r\n");
    const first = parseIcs(wrap(body)).events[0].uid;
    const second = parseIcs(wrap(body.replace(/\r\n/g, "\n"))).events[0].uid;
    expect(first).toBe(second);
    expect(first.startsWith("synth-")).toBe(true);
  });

  it("flags recurring events instead of importing the whole series", () => {
    const feed = wrap(
      [
        "BEGIN:VEVENT",
        "UID:rrule-1",
        "DTSTART;VALUE=DATE:20270110",
        "DTEND;VALUE=DATE:20270111",
        "RRULE:FREQ=WEEKLY;COUNT=10",
        "END:VEVENT",
      ].join("\r\n"),
    );
    const result = parseIcs(feed);
    expect(result.stats.recurring).toBe(1);
    expect(result.events[0].recurring).toBe(true);
  });

  it("detects non-calendar payloads", () => {
    expect(looksLikeIcs("BEGIN:VCALENDAR\r\nEND:VCALENDAR")).toBe(true);
    expect(looksLikeIcs("<html>rate limited</html>")).toBe(false);
  });
});

describe("iCalendar generation", () => {
  it("writes all-day dates literally, with an exclusive DTEND", () => {
    const body = buildFeed({
      name: "Test / property",
      timezone: "America/New_York",
      events: [
        {
          uid: "gr-1@gestionreservas.local",
          startDate: "2027-01-10",
          endDate: "2027-01-13",
          summary: "Reservado (Booking.com)",
          description: "gestionreservas-sync:1",
          stamp: new Date("2027-01-01T00:00:00Z"),
        },
      ],
    });
    expect(body).toContain("DTSTART;VALUE=DATE:20270110");
    expect(body).toContain("DTEND;VALUE=DATE:20270113");
    expect(body).toContain("SUMMARY:Reservado (Booking.com)");
    expect(body).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT5M");
    expect(body.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("survives a parse round-trip", () => {
    const body = buildFeed({
      name: "Villa, \"Sunset\"; unit 2",
      timezone: "Europe/Madrid",
      events: [
        { uid: "gr-a@x.test", startDate: "2027-03-01", endDate: "2027-03-05", summary: "Bloqueado (anfitrión)" },
        { uid: "gr-b@x.test", startDate: "2027-04-10", endDate: "2027-04-11", summary: "Reservado (Airbnb)" },
      ],
    });
    const { events } = parseIcs(body, "Europe/Madrid");
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      uid: "gr-a@x.test",
      startDate: "2027-03-01",
      endDate: "2027-03-05",
      summary: "Bloqueado (anfitrión)",
    });
  });

  it("folds long UTF-8 lines without splitting characters", () => {
    const summary = `Réservation – ${"très longue description. ".repeat(8)}`.trim();
    const body = buildFeed({
      name: "Long",
      timezone: "Europe/Madrid",
      events: [{ uid: "gr-c@x.test", startDate: "2027-05-01", endDate: "2027-05-02", summary }],
    });
    for (const line of body.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(parseIcs(body).events[0].summary).toBe(summary);
  });
});

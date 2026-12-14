import { describe, expect, it } from "vitest";
import {
  addDays,
  buildMonthGrid,
  diffDays,
  formatDateLong,
  formatRange,
  fromEpochDay,
  isValidISODate,
  isoDateInTimeZone,
  monthEnd,
  monthLabel,
  nextMonthStart,
  overlaps,
  relativeTime,
  shiftMonth,
  toEpochDay,
  weekdayIndex,
} from "@/lib/dates";

describe("calendar dates", () => {
  it("keeps the checkout day free for the next check-in", () => {
    // Stay 10 -> 13 means nights of the 10th, 11th, 12th.
    expect(overlaps("2027-01-10", "2027-01-13", "2027-01-13", "2027-01-15")).toBe(false);
    expect(overlaps("2027-01-10", "2027-01-13", "2027-01-12", "2027-01-14")).toBe(true);
    expect(overlaps("2027-01-10", "2027-01-13", "2027-01-06", "2027-01-11")).toBe(true);
  });

  it("adds and subtracts days across boundaries", () => {
    expect(addDays("2027-01-31", 1)).toBe("2027-02-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(diffDays("2027-01-10", "2027-01-13")).toBe(3);
    expect(toEpochDay(fromEpochDay(20_000))).toBe(20_000);
  });

  it("rejects impossible dates", () => {
    expect(isValidISODate("2027-02-30")).toBe(false);
    expect(isValidISODate("2027-1-1")).toBe(false);
    expect(isValidISODate("2027-12-31")).toBe(true);
  });

  it("resolves the local calendar date of an instant", () => {
    const instant = new Date("2027-01-10T23:30:00.000Z");
    expect(isoDateInTimeZone(instant, "Asia/Tokyo")).toBe("2027-01-11");
    expect(isoDateInTimeZone(instant, "America/New_York")).toBe("2027-01-10");
  });

  it("builds Monday-first month grids", () => {
    // 1 Jan 2027 is a Friday.
    expect(weekdayIndex("2027-01-01")).toBe(4);
    const grid = buildMonthGrid(2027, 1);
    expect(grid[0][0]).toBe("2026-12-28");
    expect(grid.at(-1)![6]).toBe("2027-01-31");
    expect(grid.flat()).toContain("2027-01-01");
    expect(monthEnd(2027, 2)).toBe("2027-02-28");
    expect(nextMonthStart(2027, 12)).toBe("2028-01-01");
  });

  it("shifts months across years", () => {
    expect(shiftMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
    expect(shiftMonth(2027, 12, 1)).toEqual({ year: 2028, month: 1 });
  });

  it("formats dates and relative times in Argentine Spanish", () => {
    expect(formatRange("2027-01-10", "2027-01-13")).toBe("10–13 ene");
    expect(formatRange("2027-01-30", "2027-02-02")).toBe("30 ene – 2 feb");
    expect(formatDateLong("2027-01-10")).toBe("10 de enero de 2027");
    expect(monthLabel(2027, 1)).toBe("Enero de 2027");

    const now = new Date("2027-01-10T12:00:00.000Z");
    expect(relativeTime(new Date("2027-01-10T11:55:00.000Z"), now)).toBe("hace 5 minutos");
    expect(relativeTime(now, now)).toBe("ahora");
  });
});

import { describe, expect, it } from "vitest";
import { detectEcho } from "@/lib/ics/echo";

const base = {
  source: "booking" as const,
  uid: "abc-123",
  summary: "CLOSED - Not available",
  description: null,
  startDate: "2027-01-10",
  endDate: "2027-01-13",
  firstSeenAt: new Date("2027-01-01T10:00:00Z"),
};

const counterpart = {
  source: "airbnb" as const,
  startDate: "2027-01-10",
  endDate: "2027-01-13",
  firstSeenAt: new Date("2027-01-01T09:00:00Z"),
};

describe("echo detection", () => {
  it("recognises our own published UID", () => {
    expect(
      detectEcho({ ...base, uid: "gr-0b0e5a3a-1111-4222-8333-944455556666@gestionreservas.local" }, [], "gestionreservas.local"),
    ).toEqual({ isEcho: true, reason: "uid-marker" });
  });

  it("recognises the description marker when the platform rewrote the UID", () => {
    expect(
      detectEcho({ ...base, description: "gestionreservas-sync:0b0e5a3a" }, [], "gestionreservas.local"),
    ).toEqual({ isEcho: true, reason: "text-marker" });
  });

  it("treats an explicit platform name as an echo of the other platform", () => {
    expect(
      detectEcho({ ...base, summary: "Airbnb (Not available)" }, [counterpart], "gestionreservas.local"),
    ).toEqual({ isEcho: true, reason: "platform-summary" });
  });

  it("does not guess without an exact range match", () => {
    expect(
      detectEcho(
        { ...base, summary: "Airbnb (Not available)" },
        [{ ...counterpart, startDate: "2027-01-11" }],
        "gestionreservas.local",
      ),
    ).toEqual({ isEcho: false, reason: null });
  });

  it("treats a generic unavailable block as an echo only if it mirrors an earlier block", () => {
    const later = { ...base, firstSeenAt: new Date("2027-01-02T10:00:00Z") };
    expect(detectEcho(later, [counterpart], "gestionreservas.local")).toEqual({
      isEcho: true,
      reason: "unavailable-block",
    });

    const earlier = { ...base, firstSeenAt: new Date("2027-01-01T08:00:00Z") };
    expect(detectEcho(earlier, [counterpart], "gestionreservas.local")).toEqual({
      isEcho: false,
      reason: null,
    });
  });

  it("never treats a same-platform block as an echo", () => {
    expect(
      detectEcho({ ...base, summary: "Airbnb (Not available)" }, [{ ...counterpart, source: "booking" }], "x"),
    ).toEqual({ isEcho: false, reason: null });
  });

  it("does not swallow a genuine reservation with a guest name", () => {
    expect(
      detectEcho({ ...base, summary: "Reserved - Ana García" }, [{ ...counterpart, source: "booking" }], "x"),
    ).toEqual({ isEcho: false, reason: null });
  });
});

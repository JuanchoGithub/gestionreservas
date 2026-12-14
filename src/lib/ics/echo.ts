import type { ISODate } from "@/lib/dates";

/**
 * Echo detection.
 *
 * Both platforms re-export blocks that they imported from the *other* platform.
 * If those re-exports were treated as real bookings we would publish them back
 * to their origin, which republishes them again… The rules below are ordered
 * from certain to heuristic; the reason code is stored on the row so a host can
 * review (and override) a heuristic match in the dashboard.
 */

export type EchoReason = "uid-marker" | "text-marker" | "platform-summary" | "unavailable-block";
export type PlatformSource = "airbnb" | "booking" | "manual";

export interface EchoCandidate {
  source: Exclude<PlatformSource, "manual">;
  uid: string;
  summary: string | null;
  description: string | null;
  startDate: ISODate;
  endDate: ISODate;
  firstSeenAt: Date;
}

export interface Counterpart {
  source: PlatformSource;
  startDate: ISODate;
  endDate: ISODate;
  firstSeenAt: Date;
}

const UNAVAILABLE_SUMMARY = /not available|unavailable|closed|closed off|blocked|no disponible|bloquead/i;

const PLATFORM_SUMMARY: Record<EchoCandidate["source"], RegExp> = {
  booking: /airbnb/i,
  airbnb: /booking(\.com)?/i,
};

export interface EchoVerdict {
  isEcho: boolean;
  reason: EchoReason | null;
}

export function detectEcho(
  candidate: EchoCandidate,
  counterparts: Counterpart[],
  icsDomain: string,
): EchoVerdict {
  const uid = candidate.uid.toLowerCase();
  const domain = icsDomain.toLowerCase();

  if (domain && uid.includes(`@${domain}`)) return { isEcho: true, reason: "uid-marker" };
  if (/^gr-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.test(uid)) {
    return { isEcho: true, reason: "uid-marker" };
  }

  const haystack = `${candidate.summary ?? ""}\n${candidate.description ?? ""}`;
  if (/gestionreservas/i.test(haystack) || /\[gr:[0-9a-f-]+\]/i.test(haystack)) {
    return { isEcho: true, reason: "text-marker" };
  }

  const exactMatches = counterparts.filter(
    (other) =>
      other.startDate === candidate.startDate &&
      other.endDate === candidate.endDate &&
      other.source !== candidate.source,
  );
  if (exactMatches.length === 0) return { isEcho: false, reason: null };

  if (candidate.summary && PLATFORM_SUMMARY[candidate.source].test(candidate.summary)) {
    return { isEcho: true, reason: "platform-summary" };
  }

  // A generic "CLOSED - Not available" block that mirrors an existing block on
  // the other platform, and appeared at or after it, is the shape Booking.com
  // uses for imported blocks. Only trust it when the timing makes sense.
  if (candidate.summary && UNAVAILABLE_SUMMARY.test(candidate.summary)) {
    const appearedAfter = exactMatches.some(
      (other) => other.firstSeenAt.getTime() <= candidate.firstSeenAt.getTime(),
    );
    if (appearedAfter) return { isEcho: true, reason: "unavailable-block" };
  }

  return { isEcho: false, reason: null };
}

/** Marker embedded in published feeds as a second line of defence. */
export function echoMarker(eventId: string): string {
  return `gestionreservas-sync:${eventId}`;
}

import { type ISODate, addDays, diffDays, formatRange, nights } from "@/lib/dates";
import type { EventRow } from "@/lib/db/schema";

const SOURCE_STYLE: Record<EventRow["source"], { bar: string; dot: string; label: string }> = {
  airbnb: {
    bar: "bg-rose-50 text-rose-900 ring-1 ring-rose-200/80 border-l-2 border-rose-400",
    dot: "bg-rose-500",
    label: "Airbnb",
  },
  booking: {
    bar: "bg-sky-50 text-sky-900 ring-1 ring-sky-200/80 border-l-2 border-sky-500",
    dot: "bg-sky-600",
    label: "Booking.com",
  },
  manual: {
    bar: "bg-amber-50 text-amber-900 ring-1 ring-amber-200/80 border-l-2 border-amber-400",
    dot: "bg-amber-500",
    label: "Bloqueo del anfitrión",
  },
};

interface Segment {
  key: string;
  colStart: number;
  colSpan: number;
  lane: number;
  label: string;
  title: string;
  style: string;
}

function buildWeekSegments(events: EventRow[], weekStart: ISODate): { segments: Segment[]; lanes: number } {
  const weekEnd = addDays(weekStart, 7);
  const raw = events
    .map((event) => {
      const start = event.startDate > weekStart ? event.startDate : weekStart;
      const end = event.endDate < weekEnd ? event.endDate : weekEnd;
      if (start >= end) return null;
      return {
        event,
        colStart: diffDays(weekStart, start),
        colSpan: diffDays(start, end),
      };
    })
    .filter((value): value is NonNullable<typeof value> => value !== null)
    .sort((a, b) => a.colStart - b.colStart || b.colSpan - a.colSpan);

  const laneRanges: Array<Array<[number, number]>> = [];
  const segments: Segment[] = raw.map(({ event, colStart, colSpan }) => {
    let lane = 0;
    while (laneRanges[lane]?.some(([start, end]) => colStart < end && start < colStart + colSpan)) {
      lane++;
    }
    (laneRanges[lane] ??= []).push([colStart, colStart + colSpan]);

    const style = SOURCE_STYLE[event.source];
    return {
      key: `${event.id}-${weekStart}`,
      colStart,
      colSpan,
      lane,
      label: `${formatRange(event.startDate, event.endDate)} · ${style.label}`,
      title: `${style.label} · ${formatRange(event.startDate, event.endDate)} (${nights(
        event.startDate,
        event.endDate,
      )} ${nights(event.startDate, event.endDate) === 1 ? "noche" : "noches"})${event.summary ? ` · ${event.summary}` : ""}`,
      style: style.bar,
    };
  });

  return { segments, lanes: laneRanges.length };
}

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export function Calendar({
  weeks,
  events,
  month,
  today,
}: {
  weeks: ISODate[][];
  events: EventRow[];
  month: number;
  today: ISODate;
}) {
  return (
    <div>
      <div className="grid grid-cols-7 border-b border-stone-200">
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            className="px-2 py-2 text-[11px] font-medium uppercase tracking-wide text-stone-500"
          >
            {day}
          </div>
        ))}
      </div>

      <div className="divide-y divide-stone-200">
        {weeks.map((week) => {
          const { segments, lanes } = buildWeekSegments(events, week[0]);
          return (
            <div
              key={week[0]}
              className="relative grid grid-cols-7"
              style={{ minHeight: Math.max(96, 36 + lanes * 23) }}
            >
              {week.map((day) => {
                const outside = Number(day.slice(5, 7)) !== month;
                const isToday = day === today;
                return (
                  <div
                    key={day}
                    className={[
                      "border-r border-stone-100 px-2 pt-1.5 last:border-r-0",
                      outside ? "bg-stone-50/60" : "",
                      isToday ? "bg-emerald-50/50" : "",
                    ].join(" ")}
                  >
                    <span
                      className={[
                        "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs tabular-nums",
                        isToday
                          ? "bg-emerald-700 font-semibold text-white"
                          : outside
                            ? "text-stone-400"
                            : "text-stone-600",
                      ].join(" ")}
                    >
                      {Number(day.slice(8, 10))}
                    </span>
                  </div>
                );
              })}

              {segments.map((segment) => (
                <div
                  key={segment.key}
                  title={segment.title}
                  className={`absolute flex h-[19px] items-center overflow-hidden rounded-[4px] px-1.5 text-[11px] font-medium leading-none whitespace-nowrap ${segment.style}`}
                  style={{
                    top: 34 + segment.lane * 23,
                    left: `calc(${segment.colStart} * (100% / 7) + 3px)`,
                    width: `calc(${segment.colSpan} * (100% / 7) - 6px)`,
                  }}
                >
                  <span className="truncate">{segment.label}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-4 border-t border-stone-200 px-1 pt-3 text-xs text-stone-600">
        {(["airbnb", "booking", "manual"] as const).map((source) => (
          <span key={source} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${SOURCE_STYLE[source].dot}`} />
            {SOURCE_STYLE[source].label}
          </span>
        ))}
        <span className="ml-auto text-stone-400">
          Las barras abarcan del ingreso al egreso (la última noche queda bloqueada)
        </span>
      </div>
    </div>
  );
}

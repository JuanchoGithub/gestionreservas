import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addManualBlockAction,
  deleteManualBlockAction,
  deletePropertyAction,
  resetEchoOverrideAction,
  rotateTokenAction,
  syncNowAction,
  toggleEchoAction,
  updatePropertyAction,
} from "@/app/actions";
import { Calendar } from "@/components/calendar";
import { CopyField } from "@/components/copy-field";
import { SubmitButton } from "@/components/submit-button";
import {
  addDays,
  buildMonthGrid,
  daysInMonth,
  diffDays,
  formatDateLong,
  formatRange,
  formatTimestamp,
  monthLabel,
  nextMonthStart,
  parseMonthParam,
  relativeTime,
  shiftMonth,
  todayInTimeZone,
} from "@/lib/dates";
import {
  getEchoReviewEvents,
  getManualBlocks,
  getMonthEvents,
  getOpenConflicts,
  getPropertyById,
  getRecentLogs,
} from "@/lib/queries";
import { getBaseUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

const ECHO_REASON_LABEL: Record<string, string> = {
  "uid-marker": "our UID came back",
  "text-marker": "our description marker came back",
  "platform-summary": "platform name in the summary",
  "unavailable-block": "mirrors an existing block",
  "manual-override": "reviewed by you",
};

const STATUS_STYLE: Record<string, string> = {
  success: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  error: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  skipped: "bg-stone-100 text-stone-600 ring-1 ring-stone-200",
};

function timezoneOptions(): string[] {
  try {
    return ["UTC", ...Intl.supportedValuesOf("timeZone")];
  } catch {
    return ["UTC", "Europe/Madrid", "Europe/London", "America/New_York", "America/Los_Angeles"];
  }
}

type Notice = { tone: "success" | "error" | "info"; text: string };

export default async function PropertyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const property = await getPropertyById(id);
  if (!property) notFound();

  const today = todayInTimeZone(property.timezone);
  const { year, month } = parseMonthParam(query.month, property.timezone);
  const weeks = buildMonthGrid(year, month);
  const gridStart = weeks[0][0];
  const gridEnd = addDays(weeks[weeks.length - 1][6], 1);

  const [monthEvents, manualBlocks, openConflicts, logs, echoEvents, baseUrl] = await Promise.all([
    getMonthEvents(property.id, gridStart, gridEnd),
    getManualBlocks(property.id),
    getOpenConflicts(property.id),
    getRecentLogs(property.id),
    getEchoReviewEvents(property.id),
    getBaseUrl(),
  ]);

  const monthStartDate = `${year}-${String(month).padStart(2, "0")}-01`;
  const monthEndExclusive = nextMonthStart(year, month);
  const blockedDays = new Set<string>();
  for (const event of monthEvents) {
    const start = event.startDate > monthStartDate ? event.startDate : monthStartDate;
    const end = event.endDate < monthEndExclusive ? event.endDate : monthEndExclusive;
    const count = diffDays(start, end);
    for (let index = 0; index < count; index++) blockedDays.add(addDays(start, index));
  }
  const occupancy = Math.round((blockedDays.size / daysInMonth(year, month)) * 100);

  const forAirbnb = `${baseUrl}/api/ical/${property.feedToken}/airbnb.ics`;
  const forBooking = `${baseUrl}/api/ical/${property.feedToken}/booking.ics`;

  const notices: Notice[] = [];
  if (query.created) notices.push({ tone: "success", text: "Property created. Subscribe each platform to its feed below." });
  if (query.saved) notices.push({ tone: "success", text: "Settings saved." });
  if (query.rotated) notices.push({ tone: "info", text: "Feed token rotated. Update the URLs in both platforms now — the old ones return 404." });
  if (query.blocked) notices.push({ tone: "success", text: "Manual block added. It is already in both feeds." });
  if (query.removed) notices.push({ tone: "info", text: "Manual block removed." });
  if (query.echo) notices.push({ tone: "info", text: "Echo classification updated. Runs with a manual review are left untouched." });
  if (query.synced) {
    const count = Number(query.synced);
    notices.push({
      tone: "success",
      text: count > 0 ? `Sync finished · ${count} new reservation(s) imported.` : "Sync finished · no new reservations.",
    });
  }
  if (query.error) notices.push({ tone: "error", text: decodeURIComponent(String(query.error)).slice(0, 320) });

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/" className="text-xs text-stone-500 hover:text-stone-800">
            ← All properties
          </Link>
          <div className="mt-2 flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-stone-900">{property.name}</h1>
            <span className="pill bg-stone-100 text-stone-600 ring-1 ring-stone-200">{property.timezone}</span>
            {property.isActive ? (
              <span className="pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">live</span>
            ) : (
              <span className="pill bg-amber-50 text-amber-700 ring-1 ring-amber-200">paused</span>
            )}
          </div>
          <p className="mt-1 text-sm text-stone-500">
            {property.airbnbImportUrl ? "Airbnb connected" : "Airbnb not connected"} ·{" "}
            {property.bookingImportUrl ? "Booking.com connected" : "Booking.com not connected"}
          </p>
        </div>

        <form action={syncNowAction}>
          <input type="hidden" name="id" value={property.id} />
          <SubmitButton className="btn-primary" pendingLabel="Syncing…">
            Sync now
          </SubmitButton>
        </form>
      </div>

      {notices.length > 0 ? (
        <div className="mt-5 space-y-2">
          {notices.map((notice) => (
            <p
              key={notice.text}
              className={`rounded-lg px-3 py-2 text-sm ring-1 ${
                notice.tone === "success"
                  ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                  : notice.tone === "error"
                    ? "bg-rose-50 text-rose-800 ring-rose-200"
                    : "bg-sky-50 text-sky-800 ring-sky-200"
              }`}
            >
              {notice.text}
            </p>
          ))}
        </div>
      ) : null}

      {openConflicts.length > 0 ? (
        <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50/70 p-4">
          <h2 className="text-sm font-semibold text-rose-900">
            {openConflicts.length} double booking{openConflicts.length === 1 ? "" : "s"} to resolve
          </h2>
          <ul className="mt-2 space-y-2 text-sm text-rose-900/90">
            {openConflicts.map((conflict) => (
              <li key={conflict.id} className="rounded-lg bg-white/70 px-3 py-2 ring-1 ring-rose-200">
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    <span className="font-medium">Airbnb</span>{" "}
                    {conflict.airbnb ? formatRange(conflict.airbnb.startDate, conflict.airbnb.endDate) : "—"}
                  </span>
                  <span>
                    <span className="font-medium">Booking.com</span>{" "}
                    {conflict.booking ? formatRange(conflict.booking.startDate, conflict.booking.endDate) : "—"}
                  </span>
                  <span className="text-xs text-rose-700/70">detected {relativeTime(conflict.detectedAt)}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-rose-800/80">
            Both reservations exist and must be honoured. Contact the guest who booked last and cancel or relocate
            them, then the feeds update automatically. If both blocks pre-date this service, they may be mirrored
            copies — review them in “Mirrored blocks” below.
          </p>
        </div>
      ) : null}

      <section className="card mt-6 p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">{monthLabel(year, month)}</h2>
            <p className="text-xs text-stone-500">{occupancy}% of nights blocked · {monthEvents.length} blocks visible</p>
          </div>
          <div className="flex items-center gap-1">
            {(() => {
              const prev = shiftMonth(year, month, -1);
              const next = shiftMonth(year, month, 1);
              const key = (m: { year: number; month: number }) =>
                `${m.year}-${String(m.month).padStart(2, "0")}`;
              return (
                <>
                  <Link href={`/properties/${property.id}?month=${key(prev)}`} className="btn-secondary px-2.5 py-1.5">
                    ←
                  </Link>
                  <Link href={`/properties/${property.id}`} className="btn-ghost px-2.5 py-1.5 text-xs">
                    Today
                  </Link>
                  <Link href={`/properties/${property.id}?month=${key(next)}`} className="btn-secondary px-2.5 py-1.5">
                    →
                  </Link>
                </>
              );
            })()}
          </div>
        </div>
        <Calendar weeks={weeks} events={monthEvents} month={month} today={today} />
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-sm font-semibold text-stone-900">Export feeds</h2>
          <p className="mt-1 text-xs text-stone-500">
            Import each URL into the matching platform, once. They are read-only and always serve the latest state.
          </p>

          <div className="mt-4 space-y-4">
            <div>
              <p className="label">
                Import into <span className="font-semibold">Airbnb</span> · Booking.com + host blocks
              </p>
              <CopyField value={forAirbnb} hint="Airbnb → Calendar → Availability → Connect calendars → Import" />
            </div>
            <div>
              <p className="label">
                Import into <span className="font-semibold">Booking.com</span> · Airbnb + host blocks
              </p>
              <CopyField value={forBooking} hint="Extranet → Rates & Availability → Sync calendars → Import" />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-stone-100 pt-4">
            <p className="text-[11px] text-stone-400">
              Rotating invalidates the URLs above. Guest names are never published.
            </p>
            <form action={rotateTokenAction}>
              <input type="hidden" name="id" value={property.id} />
              <SubmitButton
                className="btn-secondary px-2.5 py-1.5 text-xs"
                confirm="Rotate the feed token? The current URLs stop working immediately."
                pendingLabel="Rotating…"
              >
                Rotate token
              </SubmitButton>
            </form>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-sm font-semibold text-stone-900">Manual blocks</h2>
          <p className="mt-1 text-xs text-stone-500">
            Maintenance or personal stays. Published immediately; platforms pick them up on their next refresh.
          </p>

          <form action={addManualBlockAction} className="mt-4 space-y-3">
            <input type="hidden" name="id" value={property.id} />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="startDate">
                  Check-in
                </label>
                <input id="startDate" name="startDate" type="date" required defaultValue={today} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="endDate">
                  Check-out
                </label>
                <input
                  id="endDate"
                  name="endDate"
                  type="date"
                  required
                  defaultValue={addDays(today, 1)}
                  className="input"
                />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="summary">
                Note <span className="font-normal text-stone-400">(optional)</span>
              </label>
              <input id="summary" name="summary" className="input" placeholder="Maintenance, family visit…" />
            </div>
            <div className="flex justify-end">
              <SubmitButton pendingLabel="Blocking…">Block dates</SubmitButton>
            </div>
          </form>

          {manualBlocks.length > 0 ? (
            <ul className="mt-4 divide-y divide-stone-100 border-t border-stone-100">
              {manualBlocks.map((block) => (
                <li key={block.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm text-stone-800">
                      {formatRange(block.startDate, block.endDate)}
                      {block.endDate <= today ? <span className="ml-2 text-xs text-stone-400">past</span> : null}
                    </p>
                    <p className="truncate text-xs text-stone-500">{block.summary ?? "Blocked"}</p>
                  </div>
                  <form action={deleteManualBlockAction}>
                    <input type="hidden" name="id" value={block.id} />
                    <input type="hidden" name="propertyId" value={property.id} />
                    <SubmitButton
                      className="btn-ghost px-2 py-1 text-xs text-rose-600 hover:bg-rose-50"
                      confirm={`Remove the block ${formatRange(block.startDate, block.endDate)}?`}
                      pendingLabel="…"
                    >
                      Remove
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 border-t border-stone-100 pt-4 text-xs text-stone-400">No manual blocks.</p>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-sm font-semibold text-stone-900">Upstream feeds & settings</h2>
          <p className="mt-1 text-xs text-stone-500">
            The private iCal links you copied out of each platform. Polled every 5 minutes.
          </p>

          <form action={updatePropertyAction} className="mt-4 space-y-4">
            <input type="hidden" name="id" value={property.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="edit-name">
                  Name
                </label>
                <input id="edit-name" name="name" required defaultValue={property.name} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="edit-timezone">
                  Timezone
                </label>
                <input
                  id="edit-timezone"
                  name="timezone"
                  required
                  defaultValue={property.timezone}
                  list="timezones-edit"
                  className="input"
                />
                <datalist id="timezones-edit">
                  {timezoneOptions().map((zone) => (
                    <option key={zone} value={zone} />
                  ))}
                </datalist>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="edit-airbnb">
                Airbnb import URL
              </label>
              <input
                id="edit-airbnb"
                name="airbnbImportUrl"
                type="url"
                defaultValue={property.airbnbImportUrl ?? ""}
                className="input font-mono text-[12px]"
                placeholder="https://www.airbnb.com/calendar/ical/…"
              />
            </div>
            <div>
              <label className="label" htmlFor="edit-booking">
                Booking.com import URL
              </label>
              <input
                id="edit-booking"
                name="bookingImportUrl"
                type="url"
                defaultValue={property.bookingImportUrl ?? ""}
                className="input font-mono text-[12px]"
                placeholder="https://ical.booking.com/v1/export?t=…"
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-stone-700">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked={property.isActive}
                className="h-4 w-4 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600"
              />
              Active (include in scheduled syncs)
            </label>
            <div className="flex justify-end">
              <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
            </div>
          </form>
        </section>

        <section className="card p-5">
          <h2 className="text-sm font-semibold text-stone-900">Sync activity</h2>
          <p className="mt-1 text-xs text-stone-500">Last successful fetches, failures, and how many events were seen.</p>

          {logs.length === 0 ? (
            <p className="mt-4 text-xs text-stone-400">No syncs yet. Hit “Sync now” or wait for the cron.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-[10px] uppercase tracking-wide text-stone-400">
                    <th className="py-1.5 pr-3 font-medium">When</th>
                    <th className="py-1.5 pr-3 font-medium">Source</th>
                    <th className="py-1.5 pr-3 font-medium">Result</th>
                    <th className="py-1.5 pr-3 font-medium text-right">Seen</th>
                    <th className="py-1.5 font-medium text-right">New</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {logs.map((log) => (
                    <tr key={log.id} title={log.errorMessage ?? undefined}>
                      <td className="py-2 pr-3 whitespace-nowrap text-stone-500" title={formatTimestamp(log.startedAt)}>
                        {relativeTime(log.startedAt)}
                      </td>
                      <td className="py-2 pr-3 text-stone-700">
                        {log.source === "airbnb" ? "Airbnb" : log.source === "booking" ? "Booking" : "Host"}
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`pill ${STATUS_STYLE[log.status] ?? ""}`}>
                          {log.status === "error" ? "failed" : log.status}
                        </span>
                        {log.errorMessage ? (
                          <p className="mt-1 max-w-[260px] truncate text-[10px] text-rose-600">{log.errorMessage}</p>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums text-stone-600">{log.eventsFound}</td>
                      <td className="py-2 text-right tabular-nums text-stone-600">{log.newEvents}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="card mt-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">Mirrored blocks</h2>
            <p className="mt-1 text-xs text-stone-500">
              Blocks that each platform copied from the other. They are stored for audit but never re-published —
              that is what prevents infinite echo loops.
            </p>
          </div>
          <span className="pill bg-stone-100 text-stone-600 ring-1 ring-stone-200">{echoEvents.length}</span>
        </div>

        {echoEvents.length === 0 ? (
          <p className="mt-4 text-xs text-stone-400">Nothing mirrored yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-stone-100 border-t border-stone-100">
            {echoEvents.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-stone-800">
                    <span className="font-medium capitalize">{event.source}</span> ·{" "}
                    {formatRange(event.startDate, event.endDate)}
                    {event.isEcho ? (
                      <span className="ml-2 pill bg-stone-100 text-stone-600 ring-1 ring-stone-200">
                        {ECHO_REASON_LABEL[event.echoReason ?? ""] ?? "echo"}
                      </span>
                    ) : (
                      <span className="ml-2 pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                        treated as real
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-stone-500">
                    {event.summary ?? "No summary"} · first seen {formatDateLong(event.firstSeenAt.toISOString().slice(0, 10))}
                  </p>
                </div>
                <form action={event.echoReason === "manual-override" && !event.isEcho ? resetEchoOverrideAction : toggleEchoAction}>
                  <input type="hidden" name="id" value={event.id} />
                  <input type="hidden" name="propertyId" value={property.id} />
                  <SubmitButton className="btn-secondary px-2.5 py-1.5 text-xs" pendingLabel="…">
                    {event.echoReason === "manual-override" && !event.isEcho
                      ? "Reset to automatic"
                      : "It's a real booking"}
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-stone-900">Danger zone</h2>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-stone-500">
            Deleting removes the property, its events, and its feed URLs. The platforms will keep their last import.
          </p>
          <form action={deletePropertyAction}>
            <input type="hidden" name="id" value={property.id} />
            <SubmitButton
              className="btn-danger px-3 py-1.5 text-xs"
              confirm={`Delete “${property.name}” and all of its history? This cannot be undone.`}
              pendingLabel="Deleting…"
            >
              Delete property
            </SubmitButton>
          </form>
        </div>
      </section>
    </div>
  );
}

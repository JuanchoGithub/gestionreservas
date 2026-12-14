import Link from "next/link";
import { createPropertyAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { relativeTime } from "@/lib/dates";
import { listPropertyOverviews } from "@/lib/queries";

export const dynamic = "force-dynamic";

function timezoneOptions(): string[] {
  try {
    return ["UTC", ...Intl.supportedValuesOf("timeZone")];
  } catch {
    return ["UTC", "Europe/Madrid", "Europe/London", "America/New_York", "America/Los_Angeles"];
  }
}

function NewPropertyForm({ compact = false }: { compact?: boolean }) {
  return (
    <form action={createPropertyAction} className="space-y-4">
      <div className={compact ? "space-y-4" : "grid gap-4 sm:grid-cols-2"}>
        <div>
          <label className="label" htmlFor="name">
            Property name
          </label>
          <input id="name" name="name" required className="input" placeholder="Flat 2 · Malasaña" />
        </div>
        <div>
          <label className="label" htmlFor="timezone">
            Timezone
          </label>
          <input
            id="timezone"
            name="timezone"
            required
            defaultValue="Europe/Madrid"
            list="timezones"
            className="input"
            placeholder="Europe/Madrid"
          />
          <datalist id="timezones">
            {timezoneOptions().map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="airbnbImportUrl">
            Airbnb import URL <span className="font-normal text-stone-400">(optional now)</span>
          </label>
          <input
            id="airbnbImportUrl"
            name="airbnbImportUrl"
            type="url"
            className="input font-mono text-[12px]"
            placeholder="https://www.airbnb.com/calendar/ical/…"
          />
        </div>
        <div>
          <label className="label" htmlFor="bookingImportUrl">
            Booking.com import URL <span className="font-normal text-stone-400">(optional now)</span>
          </label>
          <input
            id="bookingImportUrl"
            name="bookingImportUrl"
            type="url"
            className="input font-mono text-[12px]"
            placeholder="https://ical.booking.com/v1/export?t=…"
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-stone-500">
          You can add these later. The export feeds are generated immediately.
        </p>
        <SubmitButton pendingLabel="Creating…">Create property</SubmitButton>
      </div>
    </form>
  );
}

function healthDot(consecutiveFailures: number, lastSuccessAt: Date | null): string {
  if (consecutiveFailures > 0) return "bg-rose-500";
  if (lastSuccessAt) return "bg-emerald-500";
  return "bg-stone-300";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const overviews = await listPropertyOverviews();

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-stone-900">Properties</h1>
          <p className="mt-1 text-sm text-stone-500">
            Each property polls both platforms every 5 minutes and publishes clean feeds back to them.
          </p>
        </div>
        {overviews.length > 0 ? (
          <span className="text-xs text-stone-400">
            {overviews.length} propert{overviews.length === 1 ? "y" : "ies"} connected
          </span>
        ) : null}
      </div>

      {error ? (
        <p className="mt-5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">
          {decodeURIComponent(error)}
        </p>
      ) : null}

      {overviews.length === 0 ? (
        <div className="card mt-6 overflow-hidden">
          <div className="border-b border-stone-200 bg-gradient-to-br from-emerald-50/70 to-white px-6 py-8">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700">
              Get started
            </p>
            <h2 className="mt-2 text-lg font-semibold text-stone-900">Connect your first property</h2>
            <ol className="mt-3 space-y-1.5 text-sm text-stone-600">
              <li>1. Paste the private iCal export URL from Airbnb and Booking.com.</li>
              <li>2. Subscribe each platform to the matching feed this app generates.</li>
              <li>3. Keep the dashboard open: conflicts and new bookings alert instantly.</li>
            </ol>
          </div>
          <div className="px-6 py-6">
            <NewPropertyForm />
          </div>
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {overviews.map(({ property, counts, health, occupiedToday, upcoming }) => (
              <Link
                key={property.id}
                href={`/properties/${property.id}`}
                className="card group p-5 transition hover:border-emerald-300 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-semibold text-stone-900">{property.name}</h2>
                    <p className="mt-0.5 text-xs text-stone-500">
                      {property.timezone}
                      {property.isActive ? "" : " · paused"}
                    </p>
                  </div>
                  <span
                    className={`pill shrink-0 ${
                      occupiedToday
                        ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                        : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    }`}
                  >
                    {occupiedToday ? "Occupied today" : "Free today"}
                  </span>
                </div>

                <dl className="mt-4 space-y-2">
                  {(["airbnb", "booking"] as const).map((source) => (
                    <div key={source} className="flex items-center justify-between text-xs">
                      <dt className="flex items-center gap-2 text-stone-600">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${healthDot(
                            health[source].consecutiveFailures,
                            health[source].lastSuccessAt,
                          )}`}
                        />
                        {source === "airbnb" ? "Airbnb" : "Booking.com"}
                      </dt>
                      <dd className="text-stone-500">
                        {health[source].consecutiveFailures > 0 ? (
                          <span className="text-rose-600">
                            failing · {health[source].consecutiveFailures}×
                          </span>
                        ) : health[source].lastSuccessAt ? (
                          `synced ${relativeTime(health[source].lastSuccessAt)}`
                        ) : (
                          "no sync yet"
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-4 flex items-center gap-3 border-t border-stone-100 pt-3 text-[11px] text-stone-500">
                  <span>{counts.airbnb} Airbnb</span>
                  <span className="text-stone-300">·</span>
                  <span>{counts.booking} Booking.com</span>
                  <span className="text-stone-300">·</span>
                  <span>{counts.manual} host</span>
                  <span className="ml-auto text-stone-400 group-hover:text-emerald-700">
                    {upcoming} upcoming →
                  </span>
                </div>
              </Link>
            ))}
          </div>

          <details className="group mt-6">
            <summary className="btn-secondary cursor-pointer list-none select-none">
              <span className="group-open:hidden">＋ Add property</span>
              <span className="hidden group-open:inline">Close</span>
            </summary>
            <div className="card mt-3 p-5">
              <NewPropertyForm compact />
            </div>
          </details>
        </>
      )}

      <p className="mt-8 text-center text-xs text-stone-400">
        Feeds are public but unguessable. Never share them; rotate the token if a URL leaks.
      </p>
    </div>
  );
}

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
  "uid-marker": "volvió nuestro UID",
  "text-marker": "volvió nuestro marcador de descripción",
  "platform-summary": "la plataforma aparece en el resumen",
  "unavailable-block": "refleja un bloqueo existente",
  "manual-override": "revisado por vos",
};

const STATUS_STYLE: Record<string, string> = {
  success: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  error: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  skipped: "bg-stone-100 text-stone-600 ring-1 ring-stone-200",
};

const STATUS_LABEL: Record<string, string> = {
  success: "correcta",
  error: "con error",
  skipped: "omitida",
};

function timezoneOptions(): string[] {
  try {
    return ["UTC", ...Intl.supportedValuesOf("timeZone")];
  } catch {
    return [
      "UTC",
      "America/Argentina/Buenos_Aires",
      "America/Mexico_City",
      "America/Bogota",
      "America/Santiago",
      "Europe/Madrid",
    ];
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
  if (query.created) {
    notices.push({
      tone: "success",
      text: "Propiedad creada. Suscribí cada plataforma a su feed debajo.",
    });
  }
  if (query.saved) notices.push({ tone: "success", text: "Configuración guardada." });
  if (query.rotated) {
    notices.push({
      tone: "info",
      text: "Token del feed rotado. Actualizá ahora las URLs en ambas plataformas; las anteriores devuelven 404.",
    });
  }
  if (query.blocked) {
    notices.push({
      tone: "success",
      text: "Bloqueo manual agregado. Ya está incluido en ambos feeds.",
    });
  }
  if (query.removed) notices.push({ tone: "info", text: "Bloqueo manual eliminado." });
  if (query.echo) {
    notices.push({
      tone: "info",
      text: "Clasificación de eco actualizada. Las ejecuciones con revisión manual quedan sin cambios.",
    });
  }
  if (query.synced) {
    const count = Number(query.synced);
    notices.push({
      tone: "success",
      text:
        count > 0
          ? `Sincronización finalizada · se importaron ${count} reservas nuevas.`
          : "Sincronización finalizada · no se importaron reservas nuevas.",
    });
  }
  if (query.error) notices.push({ tone: "error", text: decodeURIComponent(String(query.error)).slice(0, 320) });

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/" className="text-xs text-stone-500 hover:text-stone-800">
            ← Todas las propiedades
          </Link>
          <div className="mt-2 flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-stone-900">{property.name}</h1>
            <span className="pill bg-stone-100 text-stone-600 ring-1 ring-stone-200">{property.timezone}</span>
            {property.isActive ? (
              <span className="pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">activa</span>
            ) : (
              <span className="pill bg-amber-50 text-amber-700 ring-1 ring-amber-200">pausada</span>
            )}
          </div>
          <p className="mt-1 text-sm text-stone-500">
            {property.airbnbImportUrl ? "Airbnb conectado" : "Airbnb no conectado"} ·{" "}
            {property.bookingImportUrl ? "Booking.com conectado" : "Booking.com no conectado"}
          </p>
        </div>

        <form action={syncNowAction}>
          <input type="hidden" name="id" value={property.id} />
          <SubmitButton className="btn-primary" pendingLabel="Sincronizando…">
            Sincronizar ahora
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
            {openConflicts.length}{" "}
            {openConflicts.length === 1 ? "doble reserva" : "dobles reservas"} para resolver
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
                  <span className="text-xs text-rose-700/70">
                    detectada {relativeTime(conflict.detectedAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-rose-800/80">
            Ambas reservas existen y deben respetarse. Contactá al huésped que reservó más tarde y cancelá o cambiá
            la fecha; después, los feeds se actualizan automáticamente. Si ambos bloqueos son anteriores a este
            servicio, puede que sean copias reflejadas: revisalos en «Bloqueos reflejados».
          </p>
        </div>
      ) : null}

      <section className="card mt-6 p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">{monthLabel(year, month)}</h2>
            <p className="text-xs text-stone-500">
              {occupancy}% de noches bloqueadas · {monthEvents.length} bloqueos visibles
            </p>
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
                    Hoy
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
          <h2 className="text-sm font-semibold text-stone-900">Feeds de exportación</h2>
          <p className="mt-1 text-xs text-stone-500">
            Importá cada URL en la plataforma correspondiente, una sola vez. Son de solo lectura y siempre muestran
            el estado más reciente.
          </p>

          <div className="mt-4 space-y-4">
            <div>
              <p className="label">
                Importar en <span className="font-semibold">Airbnb</span> · Booking.com + bloqueos del anfitrión
              </p>
              <CopyField
                value={forAirbnb}
                hint="Airbnb → Calendario → Disponibilidad → Conectar calendarios → Importar"
              />
            </div>
            <div>
              <p className="label">
                Importar en <span className="font-semibold">Booking.com</span> · Airbnb + bloqueos del anfitrión
              </p>
              <CopyField
                value={forBooking}
                hint="Extranet → Tarifas y disponibilidad → Sincronizar calendarios → Importar"
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-stone-100 pt-4">
            <p className="text-[11px] text-stone-400">
              Rotar el token invalida las URLs anteriores. Los nombres de los huéspedes nunca se publican.
            </p>
            <form action={rotateTokenAction}>
              <input type="hidden" name="id" value={property.id} />
              <SubmitButton
                className="btn-secondary px-2.5 py-1.5 text-xs"
                confirm="¿Rotar el token del feed? Las URLs actuales dejarán de funcionar de inmediato."
                pendingLabel="Rotando…"
              >
                Rotar token
              </SubmitButton>
            </form>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-sm font-semibold text-stone-900">Bloqueos manuales</h2>
          <p className="mt-1 text-xs text-stone-500">
            Para mantenimientos o visitas personales. Se publican de inmediato; las plataformas los toman en su
            próxima actualización.
          </p>

          <form action={addManualBlockAction} className="mt-4 space-y-3">
            <input type="hidden" name="id" value={property.id} />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="startDate">
                  Ingreso
                </label>
                <input id="startDate" name="startDate" type="date" required defaultValue={today} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="endDate">
                  Egreso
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
                Nota <span className="font-normal text-stone-400">(opcional)</span>
              </label>
              <input
                id="summary"
                name="summary"
                className="input"
                placeholder="Mantenimiento, visita familiar…"
              />
            </div>
            <div className="flex justify-end">
              <SubmitButton pendingLabel="Bloqueando…">Bloquear fechas</SubmitButton>
            </div>
          </form>

          {manualBlocks.length > 0 ? (
            <ul className="mt-4 divide-y divide-stone-100 border-t border-stone-100">
              {manualBlocks.map((block) => (
                <li key={block.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm text-stone-800">
                      {formatRange(block.startDate, block.endDate)}
                      {block.endDate <= today ? (
                        <span className="ml-2 text-xs text-stone-400">pasado</span>
                      ) : null}
                    </p>
                    <p className="truncate text-xs text-stone-500">{block.summary ?? "Bloqueado"}</p>
                  </div>
                  <form action={deleteManualBlockAction}>
                    <input type="hidden" name="id" value={block.id} />
                    <input type="hidden" name="propertyId" value={property.id} />
                    <SubmitButton
                      className="btn-ghost px-2 py-1 text-xs text-rose-600 hover:bg-rose-50"
                      confirm={`¿Quitar el bloqueo ${formatRange(block.startDate, block.endDate)}?`}
                      pendingLabel="Quitando…"
                    >
                      Quitar
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 border-t border-stone-100 pt-4 text-xs text-stone-400">
              No hay bloqueos manuales.
            </p>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-sm font-semibold text-stone-900">Feeds de origen y configuración</h2>
          <p className="mt-1 text-xs text-stone-500">
            Los enlaces iCal privados que copiaste de cada plataforma. Se consultan cada 5 minutos.
          </p>

          <form action={updatePropertyAction} className="mt-4 space-y-4">
            <input type="hidden" name="id" value={property.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="edit-name">
                  Nombre
                </label>
                <input id="edit-name" name="name" required defaultValue={property.name} className="input" />
              </div>
              <div>
                <label className="label" htmlFor="edit-timezone">
                  Zona horaria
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
                URL de importación de Airbnb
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
                URL de importación de Booking.com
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
              Activa (incluir en las sincronizaciones programadas)
            </label>
            <div className="flex justify-end">
              <SubmitButton pendingLabel="Guardando…">Guardar configuración</SubmitButton>
            </div>
          </form>
        </section>

        <section className="card p-5">
          <h2 className="text-sm font-semibold text-stone-900">Actividad de sincronización</h2>
          <p className="mt-1 text-xs text-stone-500">
            Últimas consultas correctas, errores y cantidad de eventos encontrados.
          </p>

          {logs.length === 0 ? (
            <p className="mt-4 text-xs text-stone-400">
              Todavía no hay sincronizaciones. Presioná «Sincronizar ahora» o esperá al proceso programado.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-[10px] uppercase tracking-wide text-stone-400">
                    <th className="py-1.5 pr-3 font-medium">Cuándo</th>
                    <th className="py-1.5 pr-3 font-medium">Origen</th>
                    <th className="py-1.5 pr-3 font-medium">Resultado</th>
                    <th className="py-1.5 pr-3 font-medium text-right">Vistos</th>
                    <th className="py-1.5 font-medium text-right">Nuevos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {logs.map((log) => (
                    <tr key={log.id} title={log.errorMessage ?? undefined}>
                      <td className="py-2 pr-3 whitespace-nowrap text-stone-500" title={formatTimestamp(log.startedAt)}>
                        {relativeTime(log.startedAt)}
                      </td>
                      <td className="py-2 pr-3 text-stone-700">
                        {log.source === "airbnb" ? "Airbnb" : log.source === "booking" ? "Booking.com" : "Anfitrión"}
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`pill ${STATUS_STYLE[log.status] ?? ""}`}>
                          {STATUS_LABEL[log.status] ?? log.status}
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
            <h2 className="text-sm font-semibold text-stone-900">Bloqueos reflejados</h2>
            <p className="mt-1 text-xs text-stone-500">
              Bloqueos que cada plataforma copió del otro. Se guardan para auditoría, pero nunca se vuelven a
              publicar: eso evita los bucles infinitos de eco.
            </p>
          </div>
          <span className="pill bg-stone-100 text-stone-600 ring-1 ring-stone-200">{echoEvents.length}</span>
        </div>

        {echoEvents.length === 0 ? (
          <p className="mt-4 text-xs text-stone-400">Todavía no hay bloqueos reflejados.</p>
        ) : (
          <ul className="mt-4 divide-y divide-stone-100 border-t border-stone-100">
            {echoEvents.map((event) => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-stone-800">
                    <span className="font-medium">
                      {event.source === "airbnb" ? "Airbnb" : "Booking.com"}
                    </span>{" "}
                    ·{" "}
                    {formatRange(event.startDate, event.endDate)}
                    {event.isEcho ? (
                      <span className="ml-2 pill bg-stone-100 text-stone-600 ring-1 ring-stone-200">
                        {ECHO_REASON_LABEL[event.echoReason ?? ""] ?? "eco"}
                      </span>
                    ) : (
                      <span className="ml-2 pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                        considerada real
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-stone-500">
                    {event.summary ?? "Sin resumen"} · visto por primera vez{" "}
                    {formatDateLong(event.firstSeenAt.toISOString().slice(0, 10))}
                  </p>
                </div>
                <form action={event.echoReason === "manual-override" && !event.isEcho ? resetEchoOverrideAction : toggleEchoAction}>
                  <input type="hidden" name="id" value={event.id} />
                  <input type="hidden" name="propertyId" value={property.id} />
                  <SubmitButton className="btn-secondary px-2.5 py-1.5 text-xs" pendingLabel="…">
                    {event.echoReason === "manual-override" && !event.isEcho
                      ? "Restablecer a automático"
                      : "Es una reserva real"}
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-stone-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-stone-900">Zona de peligro</h2>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-stone-500">
            Eliminarla borra la propiedad, sus eventos y las URLs de sus feeds. Las plataformas conservarán la última importación.
          </p>
          <form action={deletePropertyAction}>
            <input type="hidden" name="id" value={property.id} />
            <SubmitButton
              className="btn-danger px-3 py-1.5 text-xs"
              confirm={`¿Eliminar «${property.name}» y todo su historial? Esta acción no se puede deshacer.`}
              pendingLabel="Eliminando…"
            >
              Eliminar propiedad
            </SubmitButton>
          </form>
        </div>
      </section>
    </div>
  );
}

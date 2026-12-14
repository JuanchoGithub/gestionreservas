import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { requireAuth } from "@/lib/auth";
import { relativeTime } from "@/lib/dates";
import { lastRun } from "@/lib/sync";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await requireAuth();
  const run = await lastRun();

  const status = run?.status === "success" ? "ok" : run?.status === "error" ? "error" : "idle";
  const dot =
    status === "ok" ? "bg-emerald-500" : status === "error" ? "bg-rose-500" : "bg-stone-300";

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-700 text-[11px] font-bold text-white">
              GR
            </span>
            <span className="text-sm font-semibold tracking-tight text-stone-900">GestionReservas</span>
            <span className="hidden text-xs text-stone-400 sm:inline">sincronización de disponibilidad</span>
          </Link>

          <div className="flex items-center gap-4">
            <span
              className="hidden items-center gap-1.5 text-xs text-stone-500 sm:inline-flex"
              title={run ? `Última sincronización: ${relativeTime(run.startedAt)}` : "Todavía no se sincronizó"}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
              {run ? `Última sincronización: ${relativeTime(run.startedAt)}` : "Todavía no se sincronizó"}
            </span>
            <form action={logoutAction}>
              <button type="submit" className="btn-ghost px-2.5 py-1.5 text-xs">
                Cerrar sesión
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}

import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { isAuthenticated } from "@/lib/auth";

const ERRORS: Record<string, string> = {
  invalid: "La contraseña no es correcta.",
  rate: "Hiciste demasiados intentos. Esperá unos minutos y probá de nuevo.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  if (await isAuthenticated()) redirect("/");
  const { error } = await searchParams;

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-sm font-bold text-white">
            GR
          </div>
          <div>
            <p className="text-sm font-semibold text-stone-900">GestionReservas</p>
            <p className="text-xs text-stone-500">Sincronización de disponibilidad</p>
          </div>
        </div>

        <div className="card p-6">
          <h1 className="text-lg font-semibold tracking-tight text-stone-900">Iniciar sesión</h1>
          <p className="mt-1 text-sm text-stone-500">
            Panel de anfitriones para tu calendario de Airbnb ↔ Booking.com.
          </p>

          {error ? (
            <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 ring-1 ring-rose-200">
              {ERRORS[error] ?? "No se pudo iniciar sesión. Probá de nuevo."}
            </p>
          ) : null}

          <form action={loginAction} className="mt-5 space-y-4">
            <div>
              <label className="label" htmlFor="password">
                Contraseña
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                autoFocus
                className="input"
                placeholder="••••••••"
              />
            </div>
            <SubmitButton className="btn-primary w-full" pendingLabel="Iniciando sesión…">
              Iniciar sesión
            </SubmitButton>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-stone-400">
          Definí <code className="font-mono">ADMIN_PASSWORD</code> en tu entorno para cambiar esta contraseña.
        </p>
      </div>
    </div>
  );
}

/**
 * Configuration is read lazily: `next build` evaluates server modules, and a
 * missing secret must fail at request time (with a clear message) rather than
 * break the build.
 */

let cached: AppConfig | null = null;

export interface AppConfig {
  tursoDatabaseUrl: string | null;
  tursoAuthToken: string | null;
  authSecret: string;
  adminPassword: string;
  cronSecret: string;
  icsDomain: string;
  appUrl: string;
  cancelAfterMisses: number;
  alertAfterFailures: number;
  allowPrivateFeedHosts: boolean;
  telegram: { token: string; chatId: string } | null;
}

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${name}. See .env.example.`);
  return value;
}

export function getConfig(): AppConfig {
  if (cached) return cached;

  const isProduction = process.env.NODE_ENV === "production";
  const adminPassword = process.env.ADMIN_PASSWORD?.trim() || (isProduction ? required("ADMIN_PASSWORD") : "admin");
  const authSecret =
    process.env.AUTH_SECRET?.trim() ||
    (isProduction ? required("AUTH_SECRET") : `dev-secret:${adminPassword}:not-for-production`);

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();

  cached = {
    tursoDatabaseUrl: process.env.TURSO_DATABASE_URL?.trim() || null,
    tursoAuthToken: process.env.TURSO_AUTH_TOKEN?.trim() || null,
    authSecret,
    adminPassword,
    cronSecret: process.env.CRON_SECRET?.trim() || (isProduction ? required("CRON_SECRET") : "dev-cron-secret"),
    icsDomain: (process.env.ICS_DOMAIN?.trim() || "gestionreservas.local").toLowerCase(),
    appUrl: (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/$/, ""),
    cancelAfterMisses: readInt("CANCEL_AFTER_MISSES", 2),
    alertAfterFailures: readInt("ALERT_AFTER_FAILURES", 2),
    allowPrivateFeedHosts: process.env.ALLOW_PRIVATE_FEED_HOSTS === "true" || !isProduction,
    telegram: token && chatId ? { token, chatId } : null,
  };
  return cached;
}

/** Test helper: forget memoised config after mutating process.env. */
export function resetConfigCache(): void {
  cached = null;
}

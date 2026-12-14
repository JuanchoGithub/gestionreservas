import { usingEmbeddedDatabase } from "@/lib/db";
import { lastRun } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STALE_AFTER_MS = 30 * 60 * 1000;

/**
 * Minimal uptime endpoint: checks that the database answers and reports the age
 * of the last sync so an external monitor can page when the cron stops firing.
 */
export async function GET() {
  try {
    const run = await lastRun();
    const ageMs = run ? Date.now() - new Date(run.startedAt).getTime() : null;
    return Response.json(
      {
        ok: true,
        database: usingEmbeddedDatabase() ? "local-sqlite" : "turso",
        stale: ageMs !== null && ageMs > STALE_AFTER_MS,
        lastRun: run
          ? {
              status: run.status,
              startedAt: run.startedAt,
              finishedAt: run.finishedAt,
              ageMinutes: ageMs === null ? null : Math.round(ageMs / 60000),
            }
          : null,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("[health] failed", error);
    return Response.json({ ok: false }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}

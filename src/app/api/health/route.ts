import type { NextRequest } from "next/server";
import { databaseDescription, usingEmbeddedDatabase } from "@/lib/db";
import { getConfig } from "@/lib/env";
import { lastRun } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STALE_AFTER_MS = 30 * 60 * 1000;

function describe(error: unknown): { error: string; cause: string | null } {
  const cause = (error as { cause?: unknown } | null)?.cause;
  return {
    error: error instanceof Error ? error.message : String(error),
    cause: cause ? (cause instanceof Error ? cause.message : String(cause)) : null,
  };
}

/**
 * Minimal uptime endpoint: checks that the database answers and reports the age
 * of the last sync so an external monitor can page when the cron stops firing.
 * Send `x-debug: <CRON_SECRET>` to include the failure reason while diagnosing.
 */
export async function GET(request: NextRequest) {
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
    const debug = request.headers.get("x-debug") === getConfig().cronSecret;
    return Response.json(
      {
        ok: false,
        ...(debug
          ? { ...describe(error), target: databaseDescription(), vercel: process.env.VERCEL ?? null }
          : {}),
      },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}

import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getConfig } from "@/lib/env";
import { runSync } from "@/lib/sync";

// Vercel: the maximum duration allowed for the plan in use. Raise it if your
// plan allows, or shard properties across several cron invocations.
export const maxDuration = 60;
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(request: NextRequest): boolean {
  const secret = getConfig().cronSecret;
  const header = request.headers.get("authorization") ?? "";
  const provided = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : new URL(request.url).searchParams.get("secret") ?? "";

  const given = Buffer.from(provided);
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function handle(request: NextRequest) {
  if (!authorized(request)) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }

  try {
    const summary = await runSync();
    return Response.json({ ok: true, ...summary }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[cron] sync failed", error);
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "sync failed" },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}

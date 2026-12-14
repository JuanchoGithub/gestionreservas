import type { NextRequest } from "next/server";
import { renderPropertyFeed, type FeedPlatform } from "@/lib/feed";
import { getPropertyByToken } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" },
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string; feed: string }> },
) {
  const { token, feed } = await context.params;
  const platform = feed.replace(/\.ics$/i, "") as FeedPlatform;
  if (platform !== "airbnb" && platform !== "booking") return notFound();

  // Tokens are secrets: never reveal whether a token exists or is merely rotated.
  const property = await getPropertyByToken(token);
  if (!property || !property.isActive) return notFound();

  const rendered = await renderPropertyFeed(property, platform);
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch.split(",").some((value) => value.trim() === rendered.etag)) {
    return new Response(null, {
      status: 304,
      headers: { etag: rendered.etag, "cache-control": "no-store" },
    });
  }

  return new Response(rendered.body, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="${platform}-availability.ics"`,
      // Never let an edge cache keep serving a rotated or deleted token.
      "cache-control": "no-store",
      etag: rendered.etag,
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

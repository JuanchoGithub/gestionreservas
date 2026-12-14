import { headers } from "next/headers";
import { getConfig } from "@/lib/env";

/** Public origin of the current request, used to display feed URLs. */
export async function getBaseUrl(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const proto = requestHeaders.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  if (host) return `${proto}://${host}`;
  return getConfig().appUrl;
}

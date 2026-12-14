import { lookup } from "node:dns/promises";
import { getConfig } from "@/lib/env";
import { looksLikeIcs } from "./parse";

export class FeedError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message);
    this.name = "FeedError";
    this.retryable = retryable;
  }
}

const PRIVATE_IPV4 = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
];

function isPrivateAddress(address: string): boolean {
  const ip = address.toLowerCase();
  if (ip === "::1" || ip === "::") return true;
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return true;
  if (ip.startsWith("::ffff:")) return isPrivateAddress(ip.slice(7));
  return PRIVATE_IPV4.some((pattern) => pattern.test(ip));
}

/**
 * Feed URLs are supplied by the authenticated host, but they are still fetched
 * server-side, so refuse anything that points at the internal network unless
 * explicitly allowed for local development.
 */
async function assertAllowedUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new FeedError("La URL del feed no es válida");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FeedError("La URL del feed debe usar http o https");
  }
  if (getConfig().allowPrivateFeedHosts) return url;

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new FeedError("La URL del feed apunta a localhost, algo no permitido en producción");
  }
  try {
    const resolved = await lookup(hostname, { all: true });
    if (resolved.some((entry) => isPrivateAddress(entry.address))) {
      throw new FeedError("La URL del feed resuelve a una dirección privada, algo no permitido");
    }
  } catch (error) {
    if (error instanceof FeedError) throw error;
    throw new FeedError(`No se pudo resolver el host del feed ${hostname}`, true);
  }
  return url;
}

export interface FetchOptions {
  attempts?: number;
  timeoutMs?: number;
  maxBytes?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchIcs(rawUrl: string, options: FetchOptions = {}): Promise<string> {
  const { attempts = 3, timeoutMs = 15_000, maxBytes = 8 * 1024 * 1024 } = options;
  const url = await assertAllowedUrl(rawUrl);

  let lastError: FeedError | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          accept: "text/calendar, text/plain;q=0.9, */*;q=0.8",
          "user-agent": `GestionReservas/1.0 (+${getConfig().appUrl})`,
          "cache-control": "no-cache",
          pragma: "no-cache",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        throw new FeedError(`El origen devolvió HTTP ${response.status}`, retryable);
      }

      const contentType = response.headers.get("content-type") ?? "unknown";
      const body = await response.text();
      if (body.length > maxBytes) throw new FeedError("La respuesta del feed es demasiado grande");
      if (!looksLikeIcs(body)) {
        throw new FeedError(
          `La respuesta no es un feed iCalendar (content-type: ${contentType}, ${body.length} bytes)`,
        );
      }
      return body;
    } catch (error) {
      const feedError =
        error instanceof FeedError
          ? error
          : new FeedError(
              error instanceof Error && error.name === "TimeoutError"
                ? `La solicitud del feed agotó el tiempo de espera después de ${timeoutMs} ms`
                : `La solicitud del feed falló: ${error instanceof Error ? error.message : String(error)}`,
              true,
            );
      lastError = feedError;
      if (!feedError.retryable || attempt === attempts) throw feedError;
      await sleep(400 * 2 ** (attempt - 1));
    }
  }

  throw lastError ?? new FeedError("La solicitud del feed falló");
}

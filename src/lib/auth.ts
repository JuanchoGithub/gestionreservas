import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getConfig } from "@/lib/env";

const COOKIE_NAME = "gr_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

function hmac(payload: string): string {
  return createHmac("sha256", getConfig().authSecret).update(payload).digest("base64url");
}

export function createSessionToken(now: number = Date.now()): string {
  const expiresAt = now + SESSION_MAX_AGE_SECONDS * 1000;
  const payload = `v1.${expiresAt}`;
  return `${payload}.${hmac(payload)}`;
}

export function verifySessionToken(token: string | undefined | null, now: number = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [version, expiresRaw, signature] = parts;
  if (version !== "v1") return false;

  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false;

  const expected = hmac(`${version}.${expiresRaw}`);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length) return false;
  return timingSafeEqual(given, wanted);
}

export function checkPassword(input: string): boolean {
  // Hash both sides so the comparison is constant-time regardless of length.
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const given = digest(input);
  const expected = digest(getConfig().adminPassword);
  return timingSafeEqual(given, expected);
}

export async function isAuthenticated(): Promise<boolean> {
  const store = await cookies();
  return verifySessionToken(store.get(COOKIE_NAME)?.value);
}

export async function requireAuth(): Promise<void> {
  if (!(await isAuthenticated())) redirect("/login");
}

export async function startSession(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

const MAX_FAILURES = 8;
const WINDOW_MS = 10 * 60 * 1000;
const failures = new Map<string, { count: number; resetAt: number }>();

export function loginBlockedFor(key: string): number {
  const entry = failures.get(key);
  if (!entry) return 0;
  if (entry.count < MAX_FAILURES) return 0;
  const remaining = entry.resetAt - Date.now();
  if (remaining <= 0) {
    failures.delete(key);
    return 0;
  }
  return Math.ceil(remaining / 1000);
}

export function recordLoginFailure(key: string): void {
  const entry = failures.get(key);
  const now = Date.now();
  if (!entry || entry.resetAt <= now) {
    failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export function clearLoginFailures(key: string): void {
  failures.delete(key);
}

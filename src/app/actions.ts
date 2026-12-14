"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import {
  checkPassword,
  clearLoginFailures,
  endSession,
  loginBlockedFor,
  recordLoginFailure,
  requireAuth,
  startSession,
} from "@/lib/auth";
import { isValidISODate, isValidTimeZone } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { conflicts, events, properties, syncLogs } from "@/lib/db/schema";
import { syncPropertyById } from "@/lib/sync";

function text(formData: FormData, key: string, max = 500): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalUrl(formData: FormData, key: string): string | null {
  const value = text(formData, key, 2000);
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) {
    throw new Error("Las URLs de los feeds deben empezar con http:// o https://");
  }
  return value;
}

function newFeedToken(): string {
  return randomBytes(24).toString("base64url");
}

export async function loginAction(formData: FormData): Promise<void> {
  const requestHeaders = await headers();
  const ip =
    requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    requestHeaders.get("x-real-ip") ||
    "local";

  const blockedFor = loginBlockedFor(ip);
  if (blockedFor > 0) redirect("/login?error=rate");

  const password = text(formData, "password", 200);
  if (!checkPassword(password)) {
    recordLoginFailure(ip);
    redirect("/login?error=invalid");
  }

  clearLoginFailures(ip);
  await startSession();
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/login");
}

export async function createPropertyAction(formData: FormData): Promise<void> {
  await requireAuth();

  const name = text(formData, "name", 120);
  const timezone = text(formData, "timezone", 80);
  if (!name) redirect(`/?error=${encodeURIComponent("Indicá un nombre para la propiedad")}`);
  if (!isValidTimeZone(timezone)) {
    redirect(`/?error=${encodeURIComponent("Elegí una zona horaria IANA válida")}`);
  }

  let airbnbImportUrl: string | null = null;
  let bookingImportUrl: string | null = null;
  try {
    airbnbImportUrl = optionalUrl(formData, "airbnbImportUrl");
    bookingImportUrl = optionalUrl(formData, "bookingImportUrl");
  } catch (error) {
    redirect(`/?error=${encodeURIComponent(error instanceof Error ? error.message : "URL no válida")}`);
  }

  const db = getDb();
  const [created] = await db
    .insert(properties)
    .values({
      name,
      timezone,
      airbnbImportUrl,
      bookingImportUrl,
      feedToken: newFeedToken(),
    })
    .returning({ id: properties.id });

  revalidatePath("/");
  redirect(`/properties/${created.id}?created=1`);
}

export async function updatePropertyAction(formData: FormData): Promise<void> {
  await requireAuth();

  const id = text(formData, "id", 64);
  const name = text(formData, "name", 120);
  const timezone = text(formData, "timezone", 80);
  const back = `/properties/${id}`;
  if (!id) redirect("/");
  if (!name) redirect(`${back}?error=${encodeURIComponent("Indicá un nombre para la propiedad")}`);
  if (!isValidTimeZone(timezone)) {
    redirect(`${back}?error=${encodeURIComponent("Elegí una zona horaria IANA válida")}`);
  }

  let airbnbImportUrl: string | null = null;
  let bookingImportUrl: string | null = null;
  try {
    airbnbImportUrl = optionalUrl(formData, "airbnbImportUrl");
    bookingImportUrl = optionalUrl(formData, "bookingImportUrl");
  } catch (error) {
    redirect(`${back}?error=${encodeURIComponent(error instanceof Error ? error.message : "URL no válida")}`);
  }

  const db = getDb();
  await db
    .update(properties)
    .set({
      name,
      timezone,
      airbnbImportUrl,
      bookingImportUrl,
      isActive: formData.get("isActive") === "on",
      updatedAt: new Date(),
    })
    .where(eq(properties.id, id));

  revalidatePath("/");
  revalidatePath(back);
  redirect(`${back}?saved=1`);
}

export async function deletePropertyAction(formData: FormData): Promise<void> {
  await requireAuth();
  const id = text(formData, "id", 64);
  if (!id) redirect("/");
  const db = getDb();
  // Delete children explicitly: SQLite only enforces ON DELETE CASCADE when
  // foreign keys are enabled on the connection.
  await db.delete(conflicts).where(eq(conflicts.propertyId, id));
  await db.delete(events).where(eq(events.propertyId, id));
  await db.delete(syncLogs).where(eq(syncLogs.propertyId, id));
  await db.delete(properties).where(eq(properties.id, id));
  revalidatePath("/");
  redirect("/");
}

export async function rotateTokenAction(formData: FormData): Promise<void> {
  await requireAuth();
  const id = text(formData, "id", 64);
  if (!id) redirect("/");
  await getDb()
    .update(properties)
    .set({ feedToken: newFeedToken(), updatedAt: new Date() })
    .where(eq(properties.id, id));
  revalidatePath(`/properties/${id}`);
  redirect(`/properties/${id}?rotated=1`);
}

export async function addManualBlockAction(formData: FormData): Promise<void> {
  await requireAuth();
  const id = text(formData, "id", 64);
  const back = `/properties/${id}`;
  const startDate = text(formData, "startDate", 10);
  const endDate = text(formData, "endDate", 10);
  const summary = text(formData, "summary", 160) || "Bloqueado por el anfitrión";

  if (!id) redirect("/");
  if (!isValidISODate(startDate) || !isValidISODate(endDate)) {
    redirect(`${back}?error=${encodeURIComponent("Elegí una fecha de inicio y una de fin válidas")}`);
  }
  if (endDate <= startDate) {
    redirect(
      `${back}?error=${encodeURIComponent("La fecha de egreso debe ser posterior a la de ingreso")}`,
    );
  }

  await getDb().insert(events).values({
    propertyId: id,
    source: "manual",
    startDate,
    endDate,
    summary,
    status: "confirmed",
  });

  revalidatePath("/");
  revalidatePath(back);
  redirect(`${back}?blocked=1`);
}

export async function deleteManualBlockAction(formData: FormData): Promise<void> {
  await requireAuth();
  const id = text(formData, "id", 64);
  const propertyId = text(formData, "propertyId", 64);
  if (!id || !propertyId) redirect("/");

  await getDb()
    .delete(events)
    .where(and(eq(events.id, id), eq(events.source, "manual"), eq(events.propertyId, propertyId)));

  revalidatePath("/");
  revalidatePath(`/properties/${propertyId}`);
  redirect(`/properties/${propertyId}?removed=1`);
}

export async function toggleEchoAction(formData: FormData): Promise<void> {
  await requireAuth();
  const id = text(formData, "id", 64);
  const propertyId = text(formData, "propertyId", 64);
  if (!id || !propertyId) redirect("/");

  const db = getDb();
  const [row] = await db.select().from(events).where(eq(events.id, id)).limit(1);
  if (!row || row.propertyId !== propertyId) redirect(`/properties/${propertyId}`);

  await db
    .update(events)
    .set({ isEcho: !row.isEcho, echoReason: "manual-override", updatedAt: new Date() })
    .where(eq(events.id, id));

  revalidatePath(`/properties/${propertyId}`);
  redirect(`/properties/${propertyId}?echo=1`);
}

export async function resetEchoOverrideAction(formData: FormData): Promise<void> {
  await requireAuth();
  const id = text(formData, "id", 64);
  const propertyId = text(formData, "propertyId", 64);
  if (!id || !propertyId) redirect("/");

  await getDb()
    .update(events)
    .set({ echoReason: null, updatedAt: new Date() })
    .where(eq(events.id, id));

  revalidatePath(`/properties/${propertyId}`);
  redirect(`/properties/${propertyId}?echo=1`);
}

const SOURCE_LABEL: Record<string, string> = {
  airbnb: "Airbnb",
  booking: "Booking.com",
};

export async function syncNowAction(formData: FormData): Promise<void> {
  await requireAuth();
  const id = text(formData, "id", 64);
  if (!id) redirect("/");

  const result = await syncPropertyById(id);
  revalidatePath("/");
  revalidatePath(`/properties/${id}`);

  if (!result) redirect(`/?error=${encodeURIComponent("No se encontró la propiedad")}`);

  const errors = result.sources.filter((source) => source.status === "error");
  if (errors.length > 0) {
    redirect(
      `/properties/${id}?error=${encodeURIComponent(
        errors
          .map((source) => `${SOURCE_LABEL[source.source] ?? source.source}: ${source.error}`)
          .join(" · ")
          .slice(0, 300),
      )}`,
    );
  }
  redirect(`/properties/${id}?synced=${result.newBookings}`);
}

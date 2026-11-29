"use server";

import { and, eq, notInArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { normPhone, token } from "@/lib/format";
import { sendBookingForm, sendConfirmed, sendReminder, sendSuggestTime, sendText } from "@/lib/notify";
import { recordEvent } from "@/lib/wa";

export type Result = { ok: true; id?: number; msg?: string } | { ok: false; error: string };

const done = (paths: string[] = ["/today", "/requests"]) => { for (const p of paths) revalidatePath(p, "layout"); };

export async function findByPhone(phoneRaw: string) {
  await requireSession();
  const phone = normPhone(phoneRaw);
  if (phone.length < 10) return [];
  const db = await getDb();
  return db.select({ id: s.patients.id, name: s.patients.name, age: s.patients.age, opNo: s.patients.opNo, hasDetails: sql<boolean>`${s.patients.consentAt} is not null` })
    .from(s.patients).where(eq(s.patients.phone, phone)).limit(6);
}

export async function takenSlots(date: string): Promise<string[]> {
  await requireSession();
  const db = await getDb();
  const rows = await db.select({ time: s.appointments.time }).from(s.appointments)
    .where(and(eq(s.appointments.date, date), notInArray(s.appointments.status, ["cancelled", "no_show"])));
  return rows.map((r) => r.time);
}

export async function createBooking(input: { phone: string; name: string; patientId?: number | null; reason: string; date: string; time: string; mode: "form" | "desk" }): Promise<Result & { formToken?: string }> {
  const me = await requireSession("reception");
  const phone = normPhone(input.phone);
  if (phone.length !== 10) return { ok: false, error: "Enter a 10-digit mobile number." };
  if (!input.name.trim() && !input.patientId) return { ok: false, error: "Enter the patient's name." };
  if (!input.time) return { ok: false, error: "Pick a time." };
  const db = await getDb();

  const clash = await db.select({ id: s.appointments.id }).from(s.appointments)
    .where(and(eq(s.appointments.date, input.date), eq(s.appointments.time, input.time), notInArray(s.appointments.status, ["cancelled", "no_show"]))).limit(1);
  if (clash.length) return { ok: false, error: "That time was just taken. Pick another." };

  let patient = input.patientId ? (await db.select().from(s.patients).where(eq(s.patients.id, input.patientId)))[0] : undefined;
  if (!patient) [patient] = await db.insert(s.patients).values({ name: input.name.trim(), phone }).returning();

  const [doc] = await db.select({ id: s.doctors.id }).from(s.doctors).where(eq(s.doctors.active, true)).limit(1);
  const known = !!patient.consentAt;
  const formToken = token();
  const [a] = await db.insert(s.appointments).values({
    patientId: patient.id, doctorId: me.doctorId ?? doc?.id ?? null, date: input.date, time: input.time, reason: input.reason,
    status: known ? "confirmed" : "awaiting_form", formToken,
  }).returning();

  if (known) await sendConfirmed(a.id);
  else if (input.mode === "form") await sendBookingForm(a.id);
  done();
  return { ok: true, id: a.id, formToken: known ? undefined : formToken, msg: known ? "Booked and confirmed on WhatsApp" : input.mode === "form" ? "Booked. Form sent on WhatsApp" : undefined };
}

export async function confirmAppt(id: number): Promise<Result> {
  await requireSession("reception");
  const db = await getDb();
  await db.update(s.appointments).set({ status: "confirmed" }).where(eq(s.appointments.id, id));
  await sendConfirmed(id);
  done();
  return { ok: true, msg: "Confirmed. The patient got it on WhatsApp" };
}

export async function suggestTime(id: number, date: string, time: string): Promise<Result> {
  await requireSession("reception");
  await sendSuggestTime(id, date, time);
  done();
  return { ok: true, msg: "Sent. They'll reply on WhatsApp" };
}

export async function messagePatient(patientId: number, body: string): Promise<Result> {
  await requireSession();
  if (!body.trim()) return { ok: false, error: "Type a message." };
  await sendText(patientId, body.trim());
  done(["/requests", "/messages"]);
  return { ok: true, msg: "Sent on WhatsApp" };
}

export async function resendForm(id: number): Promise<Result> {
  await requireSession("reception");
  await sendBookingForm(id);
  done();
  return { ok: true, msg: "Form sent again" };
}

export async function setStatus(id: number, status: "arrived" | "no_show" | "cancelled" | "confirmed"): Promise<Result> {
  await requireSession("reception");
  const db = await getDb();
  const [a] = await db.update(s.appointments).set({ status, arrivedAt: status === "arrived" ? new Date() : undefined }).where(eq(s.appointments.id, id)).returning();
  if (status === "cancelled") {
    const [p] = await db.select().from(s.patients).where(eq(s.patients.id, a.patientId));
    await recordEvent(p.id, p.phone, "Appointment cancelled by reception");
  }
  done(["/today", "/requests", "/queue"]);
  return { ok: true, msg: status === "arrived" ? "Sent to the doctor's list" : undefined };
}

export async function remindNow(id: number): Promise<Result> {
  await requireSession("reception");
  await sendReminder(id);
  done();
  return { ok: true, msg: "Reminder sent" };
}

export async function updatePatient(id: number, f: { name: string; phone: string; age: number | null; sex: string | null; guardian: string | null; area: string | null; alerts: string[]; medicines: string | null; referredBy: string | null }): Promise<Result> {
  await requireSession();
  const phone = normPhone(f.phone);
  if (phone.length !== 10) return { ok: false, error: "Enter a 10-digit mobile number." };
  const db = await getDb();
  await db.update(s.patients).set({ ...f, phone, alerts: f.alerts.filter(Boolean) }).where(eq(s.patients.id, id));
  revalidatePath(`/patients/${id}`);
  return { ok: true, msg: "Saved" };
}


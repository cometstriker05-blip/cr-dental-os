"use server";

import { eq } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { recordEvent, recordIncoming, send } from "@/lib/wa";

export type Intake = {
  name: string; age: string; sex: string; guardian: string; area: string; complaint: string;
  conditions: string[]; allergyDetail: string; medicines: string; referredBy: string; consent: boolean;
};

const ALERT_LABEL: Record<string, string> = {
  Diabetes: "Diabetic", "High BP": "High BP", "Heart problem": "Heart condition", Asthma: "Asthma",
  Pregnant: "Pregnant", "Blood thinners": "On blood thinners", Thyroid: "Thyroid",
};

export async function submitIntake(tok: string, f: Intake, desk: boolean): Promise<{ ok: boolean; error?: string }> {
  if (!f.name.trim()) return { ok: false, error: "Please enter the patient's name." };
  if (!f.age.trim() || isNaN(Number(f.age))) return { ok: false, error: "Please enter the age in years." };
  if (!f.consent) return { ok: false, error: "Please tick the consent box to continue." };
  const db = await getDb();
  const [a] = await db.select().from(s.appointments).where(eq(s.appointments.formToken, tok));
  if (!a) return { ok: false, error: "This link has expired. Please call the clinic." };
  if (a.status !== "awaiting_form" && a.status !== "requested") return { ok: true };
  const byDesk = desk && !!(await getSession());

  const alerts = f.conditions.filter((c) => c !== "Allergic to a medicine").map((c) => ALERT_LABEL[c] ?? c);
  if (f.conditions.includes("Allergic to a medicine")) alerts.unshift(f.allergyDetail.trim() ? `Allergic to ${f.allergyDetail.trim()}` : "Medicine allergy (ask)");

  await db.update(s.patients).set({
    name: f.name.trim(), age: Number(f.age), sex: f.sex || null, guardian: f.guardian.trim() || null, area: f.area.trim() || null,
    alerts, medicines: f.medicines.trim() || null, referredBy: f.referredBy.trim() || null, consentAt: new Date(),
  }).where(eq(s.patients.id, a.patientId));
  await db.insert(s.intakeForms).values({ appointmentId: a.id, patientId: a.patientId, data: { ...f }, filledBy: byDesk ? "reception" : "patient" });
  await db.update(s.appointments).set({ status: "requested" }).where(eq(s.appointments.id, a.id));

  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, a.patientId));
  if (byDesk) await recordEvent(p.id, p.phone, "Details filled in by reception");
  else await recordIncoming(p.phone, "Form submitted");
  await send({ patientId: p.id, phone: p.phone, body: "Thanks! We've got your details. Reception will confirm your time shortly." });
  return { ok: true };
}

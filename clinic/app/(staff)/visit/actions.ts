"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import type { RxItem, WorkItem } from "@/lib/db/schema";
import { aiReady, generate } from "@/lib/ai";
import { token } from "@/lib/format";
import { todayIso } from "@/lib/time";
import { sendPrescription } from "@/lib/notify";

export type VisitFields = { complaint: string; findings: string; treatment: string; advice: string; nextVisit: string; rx: RxItem[]; work: WorkItem[] };
export type Reading = VisitFields & { unsure: string[] };

/** The doctor opens a patient: reuse today's draft for this appointment or start one. */
export async function openVisit(apptId: number): Promise<number> {
  const me = await requireSession("doctor");
  const db = await getDb();
  const [existing] = await db.select({ id: s.visits.id }).from(s.visits).where(eq(s.visits.appointmentId, apptId)).orderBy(desc(s.visits.id)).limit(1);
  const [a] = await db.select().from(s.appointments).where(eq(s.appointments.id, apptId));
  if (a.status === "arrived" || a.status === "confirmed") await db.update(s.appointments).set({ status: "in_chair" }).where(eq(s.appointments.id, apptId));
  if (existing) return existing.id;
  const [v] = await db.insert(s.visits).values({ appointmentId: apptId, patientId: a.patientId, doctorId: me.doctorId ?? a.doctorId }).returning({ id: s.visits.id });
  return v.id;
}

const READ_SCHEMA = {
  type: "OBJECT",
  properties: {
    complaint: { type: "STRING" }, findings: { type: "STRING" }, treatment: { type: "STRING" }, advice: { type: "STRING" }, nextVisit: { type: "STRING" },
    rx: { type: "ARRAY", items: { type: "OBJECT", properties: { drug: { type: "STRING" }, dose: { type: "STRING" }, days: { type: "STRING" } }, required: ["drug", "dose", "days"] } },
    work: { type: "ARRAY", items: { type: "OBJECT", properties: { tooth: { type: "STRING" }, procedure: { type: "STRING" } }, required: ["procedure"] } },
    unsure: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["complaint", "findings", "treatment", "advice", "nextVisit", "rx", "work", "unsure"],
};

/** Reads the handwriting pad. The image carries the five labelled bands. */
export async function readInk(visitId: number, png: string): Promise<{ ok: true; reading: Reading } | { ok: false; error: string }> {
  await requireSession("doctor");
  const db = await getDb();
  const data = Buffer.from(png.replace(/^data:image\/png;base64,/, ""), "base64");
  await db.update(s.visits).set({ ink: data }).where(eq(s.visits.id, visitId));
  if (!aiReady()) return { ok: false, error: "The handwriting reader isn't connected on this server yet. Your writing is saved; type the notes below." };

  const meds = await db.select().from(s.medicines);
  const procs = await db.select().from(s.procedures);
  try {
    const text = await generate({
      system: `You read an Indian dentist's handwritten case notes from a tablet pad. The pad has five labelled bands, top to bottom: COMPLAINT, FINDINGS, TREATMENT DONE, PRESCRIPTION, NEXT VISIT. Transcribe each band into its field. Rules:
- Tooth numbers use FDI notation (11–48 adult, 51–85 child). Keep them as written, e.g. "36", "75".
- Expand common shorthand into plain words: RCT = root canal, BMP = cleaning and shaping, OHI = oral hygiene instructions, IOPA = X-ray, Ext = extraction, # = fracture, TTP = tender on percussion, c/o = complaining of. Keep it short, like a case sheet.
- Prescription: one item per medicine. Match each to this clinic's list and use the full name from it when it is clearly the same medicine; dose patterns like 1-0-1, 1-1-1, SOS; days like "5 days". Anything that isn't a medicine (mouthwash advice, diet, "warm saline rinses") goes to advice.
- Work: each procedure done today, mapped to the clinic's fee list names where possible, with the tooth.
- unsure: individual words or numbers you could not read confidently, exactly as they appear in your output.
- Empty band → empty string or empty list. Never invent anything that isn't written.
Clinic medicines: ${meds.map((m) => `${m.name} (short: ${m.short})`).join("; ")}
Fee list: ${procs.map((p) => p.name).join("; ")}`,
      parts: [{ text: "Read this page." }, { inlineData: { mimeType: "image/png", data: data.toString("base64") } }],
      schema: READ_SCHEMA, temperature: 0,
    });
    const r = JSON.parse(text) as Omit<Reading, "work"> & { work: { tooth?: string; procedure: string }[] };
    const fee = (name: string) => procs.find((p) => p.name.toLowerCase() === name.toLowerCase())?.fee ?? 0;
    return { ok: true, reading: { ...r, work: r.work.map((w) => ({ ...w, fee: fee(w.procedure) })) } };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Couldn't read the page. Type the notes below." };
  }
}

export async function saveVisit(visitId: number, f: VisitFields) {
  await requireSession("doctor");
  const db = await getDb();
  await db.update(s.visits).set({ ...f, rx: f.rx.filter((r) => r.drug.trim()), work: f.work.filter((w) => w.procedure.trim()) }).where(and(eq(s.visits.id, visitId), eq(s.visits.status, "draft")));
  return { ok: true as const, msg: "Saved" };
}

export async function signVisit(visitId: number, f: VisitFields) {
  await requireSession("doctor");
  const db = await getDb();
  const [v] = await db.select().from(s.visits).where(eq(s.visits.id, visitId));
  if (!v) return { ok: false as const, error: "Visit not found" };
  await db.update(s.visits).set({
    ...f, rx: f.rx.filter((r) => r.drug.trim()), work: f.work.filter((w) => w.procedure.trim()),
    status: "signed", signedAt: new Date(), docToken: v.docToken ?? token(),
  }).where(eq(s.visits.id, visitId));

  // First signed visit gives the patient a clinic number.
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, v.patientId));
  if (!p.opNo) {
    const [c] = await db.select().from(s.clinic).limit(1);
    await db.update(s.patients).set({ opNo: `${c.opPrefix}-${c.nextOp}` }).where(eq(s.patients.id, p.id));
    await db.update(s.clinic).set({ nextOp: c.nextOp + 1 }).where(eq(s.clinic.id, c.id));
  }
  if (v.appointmentId) await db.update(s.appointments).set({ status: "done" }).where(eq(s.appointments.id, v.appointmentId));
  await sendPrescription(visitId);
  revalidatePath("/", "layout");
  return { ok: true as const, msg: "Signed. Prescription sent on WhatsApp", id: visitId };
}

export async function addImage(patientId: number, visitId: number | null, dataUrl: string, label: string) {
  await requireSession();
  const m = dataUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!m) return { ok: false as const, error: "That file isn't an image." };
  const db = await getDb();
  await db.insert(s.images).values({ patientId, visitId, label, source: "camera", mime: m[1], data: Buffer.from(m[2], "base64") });
  revalidatePath(`/patients/${patientId}`);
  return { ok: true as const, msg: "Added" };
}

export async function sendToLab(patientId: number, visitId: number | null, f: { work: string; teeth: string; shade: string; lab: string; dueOn: string }) {
  await requireSession();
  if (!f.work.trim() || !f.lab.trim()) return { ok: false as const, error: "Enter the work and the lab." };
  const db = await getDb();
  await db.insert(s.labOrders).values({ patientId, visitId, work: f.work.trim(), teeth: f.teeth.trim() || null, shade: f.shade.trim() || null, lab: f.lab.trim(), sentOn: todayIso(), dueOn: f.dueOn || null });
  revalidatePath("/lab");
  return { ok: true as const, msg: "Added to lab work" };
}

import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema as s } from "./db";
import { dayLabel, fmtDate, fmtTime, todayIso } from "./time";
import { inr } from "./format";
import { recordEvent, recordIncoming, send } from "./wa";

type Appt = typeof s.appointments.$inferSelect;
type Patient = typeof s.patients.$inferSelect;

async function ctx(apptId: number) {
  const db = await getDb();
  const [a] = await db.select().from(s.appointments).where(eq(s.appointments.id, apptId));
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, a.patientId));
  const [c] = await db.select().from(s.clinic).limit(1);
  const [d] = a.doctorId ? await db.select().from(s.doctors).where(eq(s.doctors.id, a.doctorId)) : [];
  return { db, a, p, c, d };
}

const when = (a: Appt) => `${a.date === todayIso() ? "today" : dayLabel(a.date) === "Tomorrow" ? "tomorrow" : fmtDate(a.date, { weekday: "long", day: "numeric", month: "short" })}, ${fmtTime(a.time)}`;
const first = (p: Patient) => p.name.split(/\s+/)[0];

export async function sendBookingForm(apptId: number) {
  const { a, p, c } = await ctx(apptId);
  const forWhom = p.guardian || (p.age != null && p.age < 15) ? `${first(p)}'s visit` : "your visit";
  await send({
    patientId: p.id, phone: p.phone,
    body: `Hi ${first(p)}! Thanks for calling ${c.name}. To book ${forWhom} (${when(a)}), please fill in a few details. It takes about a minute.`,
    link: { url: `/f/${a.formToken}`, label: "Complete booking" },
    context: { kind: "form", appointmentId: a.id },
    template: { name: "booking_details", params: [first(p), c.name, when(a)], urlSuffix: a.formToken! },
  });
}

export async function sendConfirmed(apptId: number) {
  const { a, p, c, d } = await ctx(apptId);
  await send({
    patientId: p.id, phone: p.phone,
    body: `Your appointment is confirmed.\n\n${p.name}\n${when(a)}${d ? ` with ${d.name}` : ""}\n${a.reason}\n\n${c.name}\n${c.address}\n\nNeed to change it? Reply here or call ${c.phone}.`,
    context: { kind: "confirmed", appointmentId: a.id },
    template: { name: "appointment_confirmed", params: [p.name, when(a), d?.name ?? c.name, c.address] },
  });
}

export async function sendSuggestTime(apptId: number, date: string, time: string) {
  const { a, p, c } = await ctx(apptId);
  const label = `${date === todayIso() ? "today" : dayLabel(date).toLowerCase() === "tomorrow" ? "tomorrow" : fmtDate(date)}, ${fmtTime(time)}`;
  await send({
    patientId: p.id, phone: p.phone,
    body: `Sorry, ${fmtTime(a.time)} is no longer free. Would ${label} work for you?`,
    buttons: [{ id: `move:${a.id}:${date}:${time}`, title: "Yes, that works" }, { id: `call:${a.id}`, title: "Please call me" }],
    context: { kind: "suggest", appointmentId: a.id },
    template: { name: "suggest_time", params: [fmtTime(a.time), label], buttonPayloads: [`move:${a.id}:${date}:${time}`, `call:${a.id}`] },
  });
}

export async function sendReminder(apptId: number) {
  const { db, a, p, c, d } = await ctx(apptId);
  await send({
    patientId: p.id, phone: p.phone,
    body: `Reminder: ${p.name}'s appointment at ${c.name} is ${when(a)}${d ? ` with ${d.name}` : ""}.`,
    buttons: [{ id: `confirm:${a.id}`, title: "I'll be there" }, { id: `resched:${a.id}`, title: "Reschedule" }],
    context: { kind: "reminder", appointmentId: a.id },
    template: { name: "appointment_reminder", params: [p.name, c.name, when(a)], buttonPayloads: [`confirm:${a.id}`, `resched:${a.id}`] },
  });
  await db.update(s.appointments).set({ remindedAt: new Date() }).where(eq(s.appointments.id, a.id));
}

export async function sendText(patientId: number, body: string) {
  const db = await getDb();
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, patientId));
  const [c] = await db.select().from(s.clinic).limit(1);
  await send({ patientId, phone: p.phone, body, template: { name: "clinic_message", params: [c.name, body.slice(0, 900)] } });
}

export async function sendPrescription(visitId: number) {
  const db = await getDb();
  const [v] = await db.select().from(s.visits).where(eq(s.visits.id, visitId));
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, v.patientId));
  const [d] = v.doctorId ? await db.select().from(s.doctors).where(eq(s.doctors.id, v.doctorId)) : [];
  const [c] = await db.select().from(s.clinic).limit(1);
  const next = v.nextVisit ? `\nNext visit: ${v.nextVisit}` : "";
  await send({
    patientId: p.id, phone: p.phone,
    body: `Your prescription from ${d?.name ?? c.name}.${next}`,
    doc: { url: `/d/${v.docToken}/prescription.pdf`, name: `Prescription ${first(p)} ${fmtDate(todayIso(), { day: "numeric", month: "short" })}.pdf` },
    context: { kind: "rx", visitId },
    template: { name: "prescription_ready", params: [first(p), d?.name ?? c.name], urlSuffix: `${v.docToken}/prescription.pdf` },
  });
}

export async function sendReceipt(paymentId: number, balance: number) {
  const db = await getDb();
  const [pay] = await db.select().from(s.payments).where(eq(s.payments.id, paymentId));
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, pay.patientId));
  const [c] = await db.select().from(s.clinic).limit(1);
  await send({
    patientId: p.id, phone: p.phone,
    body: `Thank you! We received ${inr(pay.amount)} by ${pay.method}.${balance > 0 ? ` Balance for your treatment: ${inr(balance)}.` : ""}`,
    doc: { url: `/d/${pay.docToken}/receipt.pdf`, name: `Receipt ${pay.receiptNo}.pdf` },
    context: { kind: "receipt", paymentId },
    template: { name: "payment_receipt", params: [inr(pay.amount), pay.method, c.name], urlSuffix: `${pay.docToken}/receipt.pdf` },
  });
}

/** A patient tapped a reply button (Meta webhook or the simulator). */
export async function handleButton(phone: string, id: string, title: string) {
  await recordIncoming(phone, title);
  const [kind, apptStr, ...rest] = id.split(":");
  const apptId = Number(apptStr);
  if (!apptId) return;
  const { db, a, p, c } = await ctx(apptId);
  if (kind === "confirm") {
    if (a.status === "requested" || a.status === "awaiting_form") return;
    await recordEvent(p.id, p.phone, "Patient confirmed by WhatsApp");
    await send({ patientId: p.id, phone: p.phone, body: `Thank you, see you ${when(a)}.` });
  } else if (kind === "resched") {
    await recordEvent(p.id, p.phone, "Patient asked to reschedule");
    await db.update(s.appointments).set({ note: "Asked to reschedule on WhatsApp" }).where(eq(s.appointments.id, a.id));
    await send({ patientId: p.id, phone: p.phone, body: `No problem. Reception will call you shortly to find a new time. You can also call ${c.phone}.` });
  } else if (kind === "move") {
    const [date, time] = [rest[0], rest.slice(1).join(":")];
    await db.update(s.appointments).set({ date, time, status: "confirmed" }).where(eq(s.appointments.id, a.id));
    await sendConfirmed(a.id);
  } else if (kind === "call") {
    await recordEvent(p.id, p.phone, "Patient asked for a call back");
    await db.update(s.appointments).set({ note: "Asked for a call back" }).where(eq(s.appointments.id, a.id));
    await send({ patientId: p.id, phone: p.phone, body: `Sure, reception will call you shortly.` });
  }
}

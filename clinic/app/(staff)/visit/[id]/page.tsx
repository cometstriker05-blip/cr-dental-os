import { notFound } from "next/navigation";
import { and, desc, eq, ne } from "drizzle-orm";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { aiReady } from "@/lib/ai";
import { balanceOf } from "@/lib/money";
import { fmtStamp } from "@/lib/time";
import { VisitEditor } from "./VisitEditor";

export const metadata = { title: "Visit" };

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession("doctor");
  const id = Number((await params).id);
  const db = await getDb();
  const [v] = await db.select().from(s.visits).where(eq(s.visits.id, id));
  if (!v) notFound();
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, v.patientId));
  const [a] = v.appointmentId ? await db.select().from(s.appointments).where(eq(s.appointments.id, v.appointmentId)) : [];
  const history = await db.select().from(s.visits).where(and(eq(s.visits.patientId, p.id), ne(s.visits.id, id), eq(s.visits.status, "signed"))).orderBy(desc(s.visits.signedAt)).limit(5);
  const imgs = await db.select({ id: s.images.id, label: s.images.label, createdAt: s.images.createdAt }).from(s.images).where(eq(s.images.patientId, p.id)).orderBy(desc(s.images.id)).limit(12);
  const meds = await db.select({ name: s.medicines.name, short: s.medicines.short, dose: s.medicines.dose, days: s.medicines.days, group: s.medicines.group }).from(s.medicines);
  const procs = await db.select({ name: s.procedures.name, fee: s.procedures.fee }).from(s.procedures);
  const bal = await balanceOf(p.id);

  return (
    <VisitEditor
      visit={{ id: v.id, status: v.status, docToken: v.docToken, complaint: v.complaint, findings: v.findings, treatment: v.treatment, advice: v.advice, nextVisit: v.nextVisit, rx: v.rx, work: v.work, hasInk: !!v.ink }}
      patient={{ id: p.id, name: p.name, age: p.age, sex: p.sex, opNo: p.opNo, alerts: p.alerts, medicines: p.medicines, guardian: p.guardian }}
      reason={a?.reason ?? "Visit"}
      history={history.map((h) => ({ id: h.id, when: fmtStamp(h.signedAt ?? h.createdAt).split(",")[0], findings: h.findings, treatment: h.treatment, nextVisit: h.nextVisit }))}
      images={imgs.map((i) => ({ id: i.id, label: i.label, when: fmtStamp(i.createdAt) }))}
      meds={meds} procs={procs} due={bal.due} ai={aiReady()}
    />
  );
}

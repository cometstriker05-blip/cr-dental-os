import { and, asc, eq, lte } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db";
import { prescriptionPdf, receiptPdf, type Letterhead } from "@/lib/pdf";
import { fmtStamp } from "@/lib/time";

/**
 * Prescriptions and receipts by unguessable link. WhatsApp fetches these to attach
 * the PDF, and staff open the same link to print.
 */
export async function GET(_: Request, { params }: { params: Promise<{ token: string; file: string }> }) {
  const { token, file } = await params;
  if (!/^[A-Za-z0-9]{16,40}$/.test(token)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [c] = await db.select().from(s.clinic).limit(1);
  const date = (d: Date | string) => new Date(d).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

  let pdf: Buffer;
  if (file === "prescription.pdf") {
    const [v] = await db.select().from(s.visits).where(eq(s.visits.docToken, token));
    if (!v || v.status !== "signed") return new Response("Not found", { status: 404 });
    const [p] = await db.select().from(s.patients).where(eq(s.patients.id, v.patientId));
    const [d] = v.doctorId ? await db.select().from(s.doctors).where(eq(s.doctors.id, v.doctorId)) : await db.select().from(s.doctors).limit(1);
    const lh: Letterhead = { clinic: c, doctor: d };
    pdf = await prescriptionPdf(lh, { patient: p, date: date(v.signedAt!), complaint: v.complaint, findings: v.findings, treatment: v.treatment, advice: v.advice, nextVisit: v.nextVisit, rx: v.rx, signedAt: fmtStamp(v.signedAt!) });
  } else if (file === "receipt.pdf") {
    const [pay] = await db.select().from(s.payments).where(eq(s.payments.docToken, token));
    if (!pay) return new Response("Not found", { status: 404 });
    const [p] = await db.select().from(s.patients).where(eq(s.patients.id, pay.patientId));
    const [d] = await db.select().from(s.doctors).limit(1);
    const visits = await db.select().from(s.visits).where(and(eq(s.visits.patientId, p.id), eq(s.visits.status, "signed"), lte(s.visits.signedAt, pay.createdAt))).orderBy(asc(s.visits.signedAt));
    const items = visits.flatMap((v) => v.work);
    const charged = items.reduce((n, w) => n + w.fee, 0);
    const earlier = await db.select().from(s.payments).where(and(eq(s.payments.patientId, p.id)));
    const paidBefore = earlier.filter((x) => x.id < pay.id).reduce((n, x) => n + x.amount, 0);
    pdf = await receiptPdf({ clinic: c, doctor: d }, { receiptNo: pay.receiptNo, date: date(pay.createdAt), patient: p, items, amount: pay.amount, method: pay.method, paidBefore, charged, balance: charged - paidBefore - pay.amount });
  } else {
    return new Response("Not found", { status: 404 });
  }
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${file}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}

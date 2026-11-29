import Link from "next/link";
import { desc, eq, gte } from "drizzle-orm";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { balances } from "@/lib/money";
import { fmtClock, fmtStamp, todayIso } from "@/lib/time";
import { fmtPhone, inr } from "@/lib/format";
import { Avatar, Badge, Card, Empty, PageHeader, Stat } from "@/components/ui";
import { PayForm } from "./PayForm";

export const metadata = { title: "Billing" };

export default async function Billing() {
  await requireSession("reception");
  const db = await getDb();
  const owing = (await balances()).filter((b) => b.due > 0).sort((a, b) => +new Date(b.lastVisit ?? 0) - +new Date(a.lastVisit ?? 0));
  const signed = owing.length
    ? await db.select({ patientId: s.visits.patientId, work: s.visits.work, signedAt: s.visits.signedAt }).from(s.visits).where(eq(s.visits.status, "signed")).orderBy(desc(s.visits.signedAt))
    : [];
  const start = new Date(todayIso() + "T00:00:00+05:30");
  const today = await db.select({ pay: s.payments, name: s.patients.name }).from(s.payments)
    .innerJoin(s.patients, eq(s.patients.id, s.payments.patientId)).where(gte(s.payments.createdAt, start)).orderBy(desc(s.payments.id));
  const total = today.reduce((n, t) => n + t.pay.amount, 0);
  const by = (m: string) => today.filter((t) => t.pay.method === m).reduce((n, t) => n + t.pay.amount, 0);
  const isToday = (d: Date | string | null) => !!d && new Date(d) >= start;

  return (
    <>
      <PageHeader title="Billing" sub="Charges come from what the doctor records. Take the payment and the receipt goes to the patient on WhatsApp." />
      <Card className="grid grid-cols-2 md:grid-cols-4 gap-5 px-5 py-4 mb-6">
        <Stat label="Collected today" value={inr(total)} />
        <Stat label="UPI" value={inr(by("UPI"))} />
        <Stat label="Cash" value={inr(by("Cash"))} />
        <Stat label="Card" value={inr(by("Card"))} />
      </Card>

      <section className="mb-8">
        <h2 className="text-[13px] font-medium text-muted mb-2 px-1">To collect · {owing.length}</h2>
        {owing.length === 0 ? <Card><Empty title="All settled">Nobody owes the clinic anything.</Empty></Card> : (
          <div className="grid gap-3">
            {owing.map((b) => {
              const mine = signed.filter((v) => v.patientId === b.id);
              const last = mine[0];
              const todayCharge = mine.filter((v) => isToday(v.signedAt)).flatMap((v) => v.work).reduce((n, w) => n + w.fee, 0);
              return (
                <Card key={b.id} className="p-5">
                  <div className="flex flex-wrap items-start gap-3.5">
                    <Avatar name={b.name} size={40} />
                    <div className="flex-1 min-w-[200px]">
                      <div className="flex items-center gap-2">
                        <Link href={`/patients/${b.id}`} className="text-[15.5px] font-semibold hover:underline underline-offset-2">{b.name}</Link>
                        {isToday(b.lastVisit) && <Badge tone="brand">Seen today</Badge>}
                      </div>
                      <p className="text-[13px] text-muted tnum">{[b.opNo, fmtPhone(b.phone), last?.signedAt && `last visit ${fmtStamp(last.signedAt).split(",")[0]}`].filter(Boolean).join(" · ")}</p>
                      {last && last.work.length > 0 && <p className="text-[13px] text-ink-2 mt-1">{last.work.map((w) => `${w.tooth ? w.tooth + " " : ""}${w.procedure}`).join(", ")}</p>}
                    </div>
                    <dl className="grid grid-cols-3 gap-5 text-right">
                      <div><dt className="text-xs text-muted">Charged</dt><dd className="tnum">{inr(b.charged)}</dd></div>
                      <div><dt className="text-xs text-muted">Paid</dt><dd className="tnum">{inr(b.paid)}</dd></div>
                      <div><dt className="text-xs text-muted">Balance</dt><dd className="tnum font-semibold text-[15px]">{inr(b.due)}</dd></div>
                    </dl>
                  </div>
                  <div className="mt-4 pt-4 border-t border-line">
                    <PayForm key={`${b.id}-${b.due}`} patientId={b.id} due={b.due} suggested={todayCharge > 0 ? Math.min(todayCharge, b.due) : b.due} />
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-[13px] font-medium text-muted mb-2 px-1">Receipts today · {today.length}</h2>
        {today.length === 0 ? <Card><Empty title="No payments yet today" /></Card> : (
          <Card className="divide-y divide-line">
            {today.map(({ pay, name }) => (
              <div key={pay.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                <span className="w-16 text-[13px] text-muted tnum">{fmtClock(pay.createdAt)}</span>
                <span className="flex-1 font-medium">{name}</span>
                <span className="text-[13px] text-muted">{pay.receiptNo} · {pay.method}</span>
                <span className="w-24 text-right font-semibold tnum">{inr(pay.amount)}</span>
                <a href={`/d/${pay.docToken}/receipt.pdf`} target="_blank" rel="noreferrer" className="text-[13px] text-brand font-medium hover:underline">Print</a>
              </div>
            ))}
          </Card>
        )}
      </section>
    </>
  );
}

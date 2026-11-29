import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, gte, notInArray } from "drizzle-orm";
import { FileText } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { balanceOf } from "@/lib/money";
import { getClinic } from "@/lib/clinic";
import { dayLabel, fmtStamp, fmtTime, todayIso } from "@/lib/time";
import { fmtPhone, inr, sexLabel } from "@/lib/format";
import { Alerts, Avatar, Badge, Card, CardHeader, Empty, StatusBadge } from "@/components/ui";
import { PatientActions } from "./PatientActions";

export const metadata = { title: "Patient" };

export default async function PatientPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireSession();
  const id = Number((await params).id);
  const db = await getDb();
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, id));
  if (!p) notFound();
  const clinic = await getClinic();
  const visits = await db.select().from(s.visits).where(and(eq(s.visits.patientId, id), eq(s.visits.status, "signed"))).orderBy(desc(s.visits.signedAt));
  const pays = await db.select().from(s.payments).where(eq(s.payments.patientId, id)).orderBy(desc(s.payments.id));
  const upcoming = await db.select().from(s.appointments).where(and(eq(s.appointments.patientId, id), gte(s.appointments.date, todayIso()), notInArray(s.appointments.status, ["cancelled", "no_show", "done"]))).orderBy(s.appointments.date, s.appointments.time);
  const imgs = await db.select({ id: s.images.id, label: s.images.label, createdAt: s.images.createdAt }).from(s.images).where(eq(s.images.patientId, id)).orderBy(desc(s.images.id));
  const labs = await db.select().from(s.labOrders).where(eq(s.labOrders.patientId, id)).orderBy(desc(s.labOrders.id));
  const bal = await balanceOf(id);

  return (
    <>
      <Link href="/patients" className="text-[13px] text-muted hover:text-ink">← Patients</Link>
      <div className="flex flex-wrap items-start gap-4 mt-2 mb-6">
        <Avatar name={p.name} size={52} />
        <div className="flex-1 min-w-[220px]">
          <h1 className="text-[22px] font-semibold tracking-[-0.015em]">{p.name}</h1>
          <p className="text-[13.5px] text-muted tnum mt-0.5">{[p.opNo ?? "No OP number yet", p.age != null && `${p.age} yrs`, sexLabel(p.sex), fmtPhone(p.phone), p.area].filter(Boolean).join(" · ")}</p>
          {p.alerts.length > 0 && <div className="mt-2"><Alerts alerts={p.alerts} /></div>}
        </div>
        <PatientActions patient={{ id: p.id, name: p.name, phone: p.phone, age: p.age, sex: p.sex, guardian: p.guardian, area: p.area, alerts: p.alerts, medicines: p.medicines, referredBy: p.referredBy }}
          canBook={me.role !== "doctor"} today={todayIso()} slots={clinic.slots} />
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
        <div className="flex flex-col gap-5 min-w-0">
          <Card>
            <CardHeader title="Visits" sub={visits.length ? `${visits.length} on record` : undefined} />
            {visits.length === 0 ? <Empty title="No visits yet" /> : (
              <ol className="px-5 pb-4">
                {visits.map((v, i) => (
                  <li key={v.id} className="relative pl-6 pb-5 last:pb-1">
                    {i < visits.length - 1 && <span className="absolute left-[5px] top-3 bottom-0 w-px bg-line" />}
                    <span className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-brand bg-surface" />
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-[13px] font-medium">{fmtStamp(v.signedAt!).split(",")[0]}</p>
                      {v.docToken && <a href={`/d/${v.docToken}/prescription.pdf`} target="_blank" rel="noreferrer" className="text-[12.5px] text-brand font-medium inline-flex items-center gap-1 hover:underline"><FileText size={13} />Prescription</a>}
                    </div>
                    {v.complaint && <p className="text-[13.5px] text-muted mt-0.5">{v.complaint}</p>}
                    {v.findings && <p className="text-[13.5px] mt-1"><span className="text-muted">Findings: </span>{v.findings}</p>}
                    {v.treatment && <p className="text-[13.5px]"><span className="text-muted">Done: </span>{v.treatment}</p>}
                    {v.rx.length > 0 && <p className="text-[13.5px]"><span className="text-muted">Medicines: </span>{v.rx.map((r) => r.drug.replace(/^(Tab|Cap)\.\s*/, "")).join(", ")}</p>}
                    {v.nextVisit && <p className="text-[13.5px]"><span className="text-muted">Next: </span>{v.nextVisit}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
          {imgs.length > 0 && (
            <Card>
              <CardHeader title="X-rays & photos" />
              <div className="px-5 pb-5 grid grid-cols-3 sm:grid-cols-5 gap-2">
                {imgs.map((i) => (
                  <a key={i.id} href={`/img/${i.id}`} target="_blank" rel="noreferrer" className="aspect-square rounded-lg overflow-hidden bg-ink/90" title={`${i.label} · ${fmtStamp(i.createdAt)}`}>
                    <img src={`/img/${i.id}`} alt={i.label} className="w-full h-full object-cover" />
                  </a>
                ))}
              </div>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Money" />
            <dl className="px-5 pb-4 grid grid-cols-3 gap-3">
              <div><dt className="text-xs text-muted">Charged</dt><dd className="tnum font-medium">{inr(bal.charged)}</dd></div>
              <div><dt className="text-xs text-muted">Paid</dt><dd className="tnum font-medium">{inr(bal.paid)}</dd></div>
              <div><dt className="text-xs text-muted">Balance</dt><dd className={`tnum font-semibold ${bal.due > 0 ? "text-amber" : ""}`}>{inr(bal.due)}</dd></div>
            </dl>
            {pays.length > 0 && (
              <div className="border-t border-line divide-y divide-line">
                {pays.map((x) => (
                  <a key={x.id} href={x.docToken ? `/d/${x.docToken}/receipt.pdf` : undefined} target="_blank" rel="noreferrer" className="flex items-center justify-between px-5 py-2.5 text-[13px] hover:bg-sunken/60">
                    <span className="text-muted">{fmtStamp(x.createdAt).split(",")[0]} · {x.receiptNo} · {x.method}</span>
                    <span className="tnum font-medium">{inr(x.amount)}</span>
                  </a>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="Coming up" />
            <div className="px-5 pb-4 flex flex-col gap-2">
              {upcoming.length === 0 ? <p className="text-[13px] text-muted">Nothing booked.</p> : upcoming.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 text-[13.5px]">
                  <span>{dayLabel(a.date)}, {fmtTime(a.time)} · <span className="text-muted">{a.reason}</span></span>
                  <StatusBadge status={a.status} />
                </div>
              ))}
            </div>
          </Card>
          {labs.length > 0 && (
            <Card>
              <CardHeader title="Lab work" />
              <div className="px-5 pb-4 flex flex-col gap-2 text-[13.5px]">
                {labs.map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-2">
                    <span>{l.work}{l.teeth ? ` · ${l.teeth}` : ""} <span className="text-muted">· {l.lab}</span></span>
                    <Badge tone={l.status === "received" ? "green" : l.status === "fitted" ? "neutral" : "amber"}>{l.status === "sent" ? "At the lab" : l.status === "received" ? "Received" : "Fitted"}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          )}
          <Card>
            <CardHeader title="Details" />
            <dl className="px-5 pb-4 grid grid-cols-[110px_1fr] gap-y-1.5 text-[13.5px]">
              <dt className="text-muted">Medicines</dt><dd>{p.medicines || "None"}</dd>
              {p.guardian && <><dt className="text-muted">Guardian</dt><dd>{p.guardian}</dd></>}
              <dt className="text-muted">Heard of us</dt><dd>{p.referredBy || "Not asked"}</dd>
              <dt className="text-muted">Consent</dt><dd>{p.consentAt ? `Given ${fmtStamp(p.consentAt).split(",")[0]}` : "Not yet"}</dd>
              <dt className="text-muted">WhatsApp</dt><dd><Link href={`/messages?p=${p.phone}`} className="text-brand font-medium hover:underline">Open chat</Link></dd>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}

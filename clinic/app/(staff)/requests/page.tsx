import { AutoRefresh } from "@/components/AutoRefresh";
import { asc, desc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { getClinic } from "@/lib/clinic";
import { dayLabel, fmtStamp, fmtTime, todayIso } from "@/lib/time";
import { fmtPhone, sexLabel } from "@/lib/format";
import { Alerts, Avatar, Badge, Card, Empty, PageHeader } from "@/components/ui";
import { RequestActions } from "@/components/RequestActions";
import { BookingButton } from "@/components/BookingDialog";

export const metadata = { title: "Requests" };

export default async function Requests() {
  await requireSession("reception");
  const db = await getDb();
  const clinic = await getClinic();
  const today = todayIso();
  const rows = await db.select({ a: s.appointments, p: s.patients }).from(s.appointments)
    .innerJoin(s.patients, eq(s.patients.id, s.appointments.patientId))
    .where(inArray(s.appointments.status, ["requested", "awaiting_form"]))
    .orderBy(asc(s.appointments.date), asc(s.appointments.time));
  const forms = rows.length
    ? await db.select().from(s.intakeForms).where(inArray(s.intakeForms.appointmentId, rows.map((r) => r.a.id))).orderBy(desc(s.intakeForms.id))
    : [];
  const review = rows.filter((r) => r.a.status === "requested");
  const waiting = rows.filter((r) => r.a.status === "awaiting_form");

  return (
    <>
      <AutoRefresh seconds={20} />
      <PageHeader title="Requests" sub="Phone bookings. The patient fills their details on WhatsApp, then you confirm."
        actions={<BookingButton today={today} slots={clinic.slots} />} />

      <section className="mb-8">
        <h2 className="text-[13px] font-medium text-muted mb-2 px-1">To confirm · {review.length}</h2>
        {review.length === 0 ? <Card><Empty title="Nothing to confirm">Forms patients send back show here.</Empty></Card> : (
          <div className="grid gap-3">
            {review.map(({ a, p }) => {
              const f = forms.find((x) => x.appointmentId === a.id);
              const d = (f?.data ?? {}) as Record<string, any>;
              return (
                <Card key={a.id} className="p-5 fade-up">
                  <div className="flex flex-wrap items-start gap-3.5">
                    <Avatar name={p.name} size={40} />
                    <div className="flex-1 min-w-[200px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/patients/${p.id}`} className="text-[15.5px] font-semibold hover:underline underline-offset-2">{p.name}</Link>
                        {f?.filledBy === "reception" && <Badge>Filled by reception</Badge>}
                      </div>
                      <p className="text-[13px] text-muted mt-0.5 tnum">{fmtPhone(p.phone)}{p.age != null && ` · ${p.age} yrs`}{p.sex && ` · ${sexLabel(p.sex)}`}{p.area && ` · ${p.area}`}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[15px] font-semibold tnum">{dayLabel(a.date)}, {fmtTime(a.time)}</p>
                      <p className="text-[13px] text-muted">{a.reason}</p>
                    </div>
                  </div>
                  {p.alerts.length > 0 && <div className="mt-4"><Alerts alerts={p.alerts} /></div>}
                  <dl className="mt-4 grid sm:grid-cols-2 gap-x-6 gap-y-2.5 text-[13.5px] rounded-xl bg-sunken/70 px-4 py-3.5">
                    <div><dt className="text-xs text-muted">Problem</dt><dd>{d.complaint || "Not given"}</dd></div>
                    <div><dt className="text-xs text-muted">Medicines they take</dt><dd>{d.medicines || "None"}</dd></div>
                    {p.guardian && <div><dt className="text-xs text-muted">Guardian</dt><dd>{p.guardian}</dd></div>}
                    {d.referredBy && <div><dt className="text-xs text-muted">Heard about us</dt><dd>{d.referredBy}</dd></div>}
                  </dl>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <RequestActions id={a.id} patientId={p.id} status={a.status} formToken={a.formToken} date={a.date} slots={clinic.slots} today={today} />
                    {f && <span className="text-xs text-muted">Form received {fmtStamp(f.submittedAt)}</span>}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-[13px] font-medium text-muted mb-2 px-1">Waiting for the patient's form · {waiting.length}</h2>
        {waiting.length === 0 ? <Card><Empty title="No forms pending" /></Card> : (
          <Card className="divide-y divide-line">
            {waiting.map(({ a, p }) => (
              <div key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
                <Avatar name={p.name} />
                <div className="flex-1 min-w-[180px]">
                  <p className="font-medium">{p.name}</p>
                  <p className="text-[13px] text-muted tnum">{fmtPhone(p.phone)} · {dayLabel(a.date)}, {fmtTime(a.time)} · {a.reason} · sent {fmtStamp(a.createdAt)}</p>
                </div>
                <RequestActions id={a.id} patientId={p.id} status={a.status} formToken={a.formToken} date={a.date} slots={clinic.slots} today={today} />
              </div>
            ))}
          </Card>
        )}
      </section>
    </>
  );
}

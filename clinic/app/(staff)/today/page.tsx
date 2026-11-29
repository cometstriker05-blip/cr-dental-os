import { AutoRefresh } from "@/components/AutoRefresh";
import Link from "next/link";
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { getClinic } from "@/lib/clinic";
import { addDays, dayLabel, fmtDate, fmtTime, todayIso } from "@/lib/time";
import { fmtPhone, inr } from "@/lib/format";
import { Alerts, Avatar, Card, Empty, PageHeader, Stat, StatusBadge, cx } from "@/components/ui";
import { BookingButton } from "@/components/BookingDialog";
import { ApptActions } from "@/components/ApptActions";

export const metadata = { title: "Today" };

export default async function Today({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  await requireSession("reception");
  const { d } = await searchParams;
  const today = todayIso();
  const date = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today;
  const db = await getDb();
  const clinic = await getClinic();

  const rows = await db.select({ a: s.appointments, p: s.patients }).from(s.appointments)
    .innerJoin(s.patients, eq(s.patients.id, s.appointments.patientId))
    .where(and(eq(s.appointments.date, date), inArray(s.appointments.status, ["confirmed", "arrived", "in_chair", "done", "no_show", "cancelled"])))
    .orderBy(asc(s.appointments.time));
  const pendingCount = (await db.select({ n: sql<number>`count(*)::int` }).from(s.appointments)
    .where(and(eq(s.appointments.date, date), inArray(s.appointments.status, ["requested", "awaiting_form"]))))[0].n;

  const startOfDay = new Date(date + "T00:00:00+05:30");
  const collected = date === today
    ? (await db.select({ n: sql<number>`coalesce(sum(${s.payments.amount}),0)::int` }).from(s.payments).where(gte(s.payments.createdAt, startOfDay)))[0].n
    : null;

  const live = rows.filter((r) => !["cancelled", "no_show"].includes(r.a.status));
  const waiting = rows.filter((r) => r.a.status === "arrived").length;
  const seen = rows.filter((r) => r.a.status === "done").length;
  const morning = rows.filter((r) => r.a.time < "14:00");
  const evening = rows.filter((r) => r.a.time >= "14:00");

  return (
    <>
      <AutoRefresh seconds={20} />
      <PageHeader
        title={dayLabel(date) === "Today" ? "Today" : dayLabel(date)}
        sub={fmtDate(date, { weekday: "long", day: "numeric", month: "long" })}
        actions={
          <>
            <div className="flex items-center rounded-lg border border-line-strong bg-surface h-10">
              <Link href={`/today?d=${addDays(date, -1)}`} className="h-full px-2.5 grid place-items-center text-muted hover:text-ink" aria-label="Previous day"><ChevronLeft size={17} /></Link>
              <Link href="/today" className={cx("h-full px-3 grid place-items-center text-[13.5px] font-medium border-x border-line", date === today ? "text-muted" : "text-ink")}>Today</Link>
              <Link href={`/today?d=${addDays(date, 1)}`} className="h-full px-2.5 grid place-items-center text-muted hover:text-ink" aria-label="Next day"><ChevronRight size={17} /></Link>
            </div>
            <BookingButton today={today} slots={clinic.slots} />
          </>
        }
      />

      <Card className="grid grid-cols-2 md:grid-cols-4 gap-5 px-5 py-4 mb-5">
        <Stat label="Booked" value={live.length} />
        <Stat label="Waiting now" value={waiting} />
        <Stat label="Seen" value={seen} />
        {collected != null ? <Stat label="Collected" value={inr(collected)} /> : <Stat label="To confirm" value={pendingCount} />}
      </Card>

      {date === today && pendingCount > 0 && (
        <Link href="/requests" className="flex items-center justify-between gap-3 rounded-xl bg-amber-soft text-amber px-4 py-3 mb-5 text-[13.5px] font-medium hover:brightness-[0.98]">
          <span>{pendingCount} {pendingCount === 1 ? "booking is" : "bookings are"} waiting for a form or your confirmation</span>
          <span className="flex items-center gap-1">Open requests <ChevronRight size={16} /></span>
        </Link>
      )}

      {rows.length === 0 ? (
        <Card><Empty title="Nothing booked" action={<BookingButton today={today} slots={clinic.slots} label="Book someone" />}>Bookings confirmed for this day show here.</Empty></Card>
      ) : (
        <div className="flex flex-col gap-5">
          {[["Morning", morning], ["Evening", evening]].map(([label, list]: any) => list.length > 0 && (
            <section key={label}>
              <h2 className="text-[13px] font-medium text-muted mb-2 px-1">{label}</h2>
              <Card className="divide-y divide-line">
                {list.map(({ a, p }: any) => (
                  <div key={a.id} className={cx("flex items-center gap-2.5 sm:gap-3.5 px-4 sm:px-5 py-3.5", ["cancelled", "no_show"].includes(a.status) && "opacity-55")}>
                    <span className="w-[58px] sm:w-[68px] shrink-0 text-[13.5px] sm:text-[14px] font-semibold tnum">{fmtTime(a.time)}</span>
                    <span className="hidden sm:block"><Avatar name={p.name} /></span>
                    <Link href={`/patients/${p.id}`} className="min-w-0 flex-1 group">
                      <p className="font-medium text-[14.5px] truncate group-hover:underline underline-offset-2">{p.name}{p.age != null && <span className="text-muted font-normal"> · {p.age}</span>}</p>
                      <p className="text-[13px] text-muted truncate">{a.reason} · <span className="tnum">{fmtPhone(p.phone)}</span>{a.note && <span className="text-amber"> · {a.note}</span>}</p>
                    </Link>
                    <div className="hidden md:block"><Alerts alerts={p.alerts} /></div>
                    {a.status !== "confirmed" && <StatusBadge status={a.status} />}
                    <ApptActions id={a.id} status={a.status} />
                  </div>
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

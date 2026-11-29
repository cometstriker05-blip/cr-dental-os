import Link from "next/link";
import { and, asc, eq, inArray } from "drizzle-orm";
import { ChevronRight } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { fmtTime, todayIso } from "@/lib/time";
import { sexLabel } from "@/lib/format";
import { Alerts, Avatar, Badge, Card, Empty, PageHeader, cx } from "@/components/ui";
import { AutoRefresh } from "@/components/AutoRefresh";

export const metadata = { title: "Patients today" };

export default async function Queue() {
  await requireSession("doctor");
  const db = await getDb();
  const rows = await db.select({ a: s.appointments, p: s.patients }).from(s.appointments)
    .innerJoin(s.patients, eq(s.patients.id, s.appointments.patientId))
    .where(and(eq(s.appointments.date, todayIso()), inArray(s.appointments.status, ["confirmed", "arrived", "in_chair", "done"])))
    .orderBy(asc(s.appointments.time));
  const inChair = rows.filter((r) => r.a.status === "in_chair");
  const waiting = rows.filter((r) => r.a.status === "arrived").sort((x, y) => +new Date(x.a.arrivedAt ?? 0) - +new Date(y.a.arrivedAt ?? 0));
  const later = rows.filter((r) => r.a.status === "confirmed");
  const done = rows.filter((r) => r.a.status === "done");

  const Row = ({ a, p, primary }: { a: typeof s.appointments.$inferSelect; p: typeof s.patients.$inferSelect; primary?: boolean }) => {
    const mins = a.arrivedAt ? Math.max(0, Math.round((Date.now() - new Date(a.arrivedAt).getTime()) / 60000)) : null;
    const href = a.status === "done" ? `/patients/${p.id}` : `/visit/start/${a.id}`;
    return (
      <Link href={href} className={cx("flex items-center gap-4 px-5 hover:bg-sunken/60 transition-colors", primary ? "py-4" : "py-3")}>
        <Avatar name={p.name} size={primary ? 44 : 36} />
        <div className="min-w-0 flex-1">
          <p className={cx("font-medium truncate", primary ? "text-[16px]" : "text-[14.5px]")}>{p.name}
            <span className="text-muted font-normal"> · {p.age ?? "?"} {p.sex ? sexLabel(p.sex).toLowerCase() : ""}</span></p>
          <p className="text-[13px] text-muted truncate">{a.reason} · {fmtTime(a.time)}{p.opNo ? ` · ${p.opNo}` : " · New patient"}</p>
          {p.alerts.length > 0 && <div className="mt-1.5"><Alerts alerts={p.alerts} /></div>}
        </div>
        {a.status === "arrived" && mins != null && <span className="text-[13px] text-muted tnum whitespace-nowrap">waiting {mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h`}</span>}
        {a.status === "in_chair" && <Badge tone="brand">In the chair</Badge>}
        {a.status === "done" && <Badge tone="green">Done</Badge>}
        <ChevronRight size={18} className="text-faint" />
      </Link>
    );
  };

  return (
    <>
      <AutoRefresh seconds={20} />
      <PageHeader title="Patients today" sub={`${waiting.length + inChair.length} waiting · ${done.length} seen`} />
      <div className="flex flex-col gap-6">
        {inChair.length > 0 && (
          <section>
            <h2 className="text-[13px] font-medium text-muted mb-2 px-1">In the chair</h2>
            <Card className="divide-y divide-line">{inChair.map((r) => <Row key={r.a.id} {...r} primary />)}</Card>
          </section>
        )}
        <section>
          <h2 className="text-[13px] font-medium text-muted mb-2 px-1">Waiting · in the order they arrived</h2>
          {waiting.length ? <Card className="divide-y divide-line">{waiting.map((r) => <Row key={r.a.id} {...r} primary />)}</Card>
            : <Card><Empty title="No one waiting">When reception marks a patient as arrived, they appear here.</Empty></Card>}
        </section>
        {later.length > 0 && (
          <section>
            <h2 className="text-[13px] font-medium text-muted mb-2 px-1">Still to come</h2>
            <Card className="divide-y divide-line">{later.map((r) => <Row key={r.a.id} {...r} />)}</Card>
          </section>
        )}
        {done.length > 0 && (
          <section>
            <h2 className="text-[13px] font-medium text-muted mb-2 px-1">Seen today</h2>
            <Card className="divide-y divide-line">{done.map((r) => <Row key={r.a.id} {...r} />)}</Card>
          </section>
        )}
      </div>
    </>
  );
}

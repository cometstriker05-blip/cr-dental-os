"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BellRing, Cake, CalendarDays, FlaskConical, Hourglass, MessageCircle, Package, Phone, ReceiptIndianRupee, TriangleAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/StatCard";
import StatusBadge from "@/components/StatusBadge";
import EmptyState from "@/components/EmptyState";
import Segmented from "@/components/Segmented";
import { StatCardSkeleton, RowsSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { getClinic } from "@/lib/clinic";
import { firstName, formatINR, formatTime, phoneForLinks } from "@/lib/format";

// The one action that moves each visit forward, right from the schedule.
const NEXT: Record<string, { status: string; label: string }> = {
  scheduled: { status: "checked_in", label: "Check in" },
  confirmed: { status: "checked_in", label: "Check in" },
  checked_in: { status: "in_progress", label: "Start" },
  in_progress: { status: "completed", label: "Complete" },
};

type TrendPoint = { date: string; revenue: number };

function RevenueChart({ trend }: { trend: TrendPoint[] }) {
  const [mode, setMode] = useState<"daily" | "cumulative">("daily");
  const data = useMemo(() => {
    if (mode === "daily") return trend;
    let run = 0;
    return trend.map((t) => ({ date: t.date, revenue: (run += t.revenue) }));
  }, [trend, mode]);
  const max = Math.max(...data.map((t) => t.revenue), 1);
  const total = trend.reduce((s, t) => s + t.revenue, 0);

  return (
    <section className="border border-line rounded-xl bg-surface p-5">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="text-base font-semibold text-ink">Collections · last 7 days</h2>
          <p className="text-xs text-muted mt-0.5">
            <span className="font-mono text-ink">{formatINR(total)}</span> total · <span className="font-mono text-ink">{formatINR(total / 7)}</span> a day on average
          </p>
        </div>
        <Segmented size="sm" label="Chart view" value={mode} onChange={setMode} options={[["daily", "Daily"], ["cumulative", "Running total"]]} />
      </div>
      <div className="flex items-end gap-3 h-36" role="img" aria-label={`Collections, ${mode}, total ${formatINR(total)}`}>
        {data.map((t) => {
          const h = Math.max((t.revenue / max) * 100, 2);
          const d = new Date(t.date + "T00:00:00");
          const isToday = t.date === trend[trend.length - 1]?.date;
          return (
            <div key={t.date} className="flex-1 flex flex-col items-center gap-2 group">
              <div className="w-full flex items-end h-28 relative">
                <span className="absolute left-1/2 -translate-x-1/2 font-mono text-[10px] text-ink opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap"
                  style={{ bottom: `calc(${h}% + 4px)` }}>
                  {formatINR(t.revenue)}
                </span>
                <div className={`w-full rounded-md transition-colors ${isToday ? "bg-clinical" : "bg-clinical/25 group-hover:bg-clinical/45"}`} style={{ height: `${h}%` }} />
              </div>
              <span className={`font-mono text-[10px] uppercase ${isToday ? "text-ink" : "text-muted"}`}>
                {isToday ? "Today" : d.toLocaleDateString("en-IN", { weekday: "short" })}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AttentionRow({ icon: Icon, tone, title, detail, href, action }: {
  icon: any; tone: string; title: React.ReactNode; detail?: React.ReactNode; href?: string; action?: React.ReactNode;
}) {
  const body = (
    <>
      <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tone}`}><Icon size={15} strokeWidth={1.9} /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-ink truncate">{title}</span>
        {detail && <span className="block text-xs text-muted truncate">{detail}</span>}
      </span>
    </>
  );
  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      {href ? <Link href={href} className="flex items-center gap-3 flex-1 min-w-0 hover:opacity-80">{body}</Link> : <div className="flex items-center gap-3 flex-1 min-w-0">{body}</div>}
      {action}
    </li>
  );
}

export default function TodayPage() {
  const { toast } = useToast();
  const [summary, setSummary] = useState<any>(null);
  const [me, setMe] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.dashboardSummary().then(setSummary).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    api.me().then(setMe).catch(() => {});
    const t = setInterval(load, 60_000); // keep the front desk view fresh
    return () => clearInterval(t);
  }, [load]);

  async function advance(a: any) {
    const step = NEXT[a.status];
    if (!step) return;
    setBusy(a.id);
    try {
      await api.updateAppointment(a.id, { status: step.status });
      toast(`${a.patient_name} — ${step.label.toLowerCase() === "check in" ? "checked in" : step.label.toLowerCase() === "start" ? "in the chair" : "visit complete"}`, "success");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(null);
    }
  }

  const now = new Date();
  const greeting = now.getHours() < 12 ? "Good morning" : now.getHours() < 17 ? "Good afternoon" : "Good evening";
  const name = me ? (me.role === "doctor" ? `Dr. ${firstName(me.name)}` : /admin/i.test(me.name) ? "" : firstName(me.name)) : "";
  const canBill = me && ["admin", "receptionist"].includes(me.role);
  const schedule: any[] = summary?.today_schedule || [];
  const active = schedule.filter((a) => !["cancelled"].includes(a.status));
  const done = active.filter((a) => a.status === "completed").length;
  const waiting = active.filter((a) => a.status === "checked_in");
  const att = summary?.attention;
  const clinicName = getClinic().clinic_name;

  const attentionCount = att
    ? att.birthdays.length + att.lab_ready.length + att.lab_overdue.length + att.low_stock.length +
      (att.waitlist_waiting ? 1 : 0) + (att.recall_due ? 1 : 0) + (summary.outstanding_count ? 1 : 0)
    : 0;

  return (
    <div>
      <PageHeader
        eyebrow={now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        title={`${greeting}${name ? `, ${name}` : ""}`}
        description={summary
          ? active.length === 0
            ? "No appointments booked for today yet."
            : `${active.length} appointment${active.length === 1 ? "" : "s"} today · ${done} done${waiting.length ? ` · ${waiting.length} waiting` : ""}`
          : "Loading today…"}
        actions={<Button asChild variant="outline"><Link href="/appointments"><CalendarDays size={16} /> Open calendar</Link></Button>}
      />

      {error && <p className="text-sm text-danger mb-4 bg-danger/10 border border-danger/20 px-3 py-2 rounded-lg" role="alert">{error}</p>}

      {!summary && !error ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)}</div>
      ) : summary ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatCard label="Today" value={`${done}/${active.length}`} sub={`visits done${waiting.length ? ` · ${waiting.length} waiting` : ""}`} tone="clinical" href="/appointments" />
            <StatCard label="Collected today" value={formatINR(summary.revenue_today)} sub={`${formatINR(summary.revenue_this_month)} this month`} tone="success" href="/billing" />
            <StatCard label="Outstanding" value={formatINR(summary.outstanding_total)} sub={`${summary.outstanding_count} unpaid invoice${summary.outstanding_count === 1 ? "" : "s"}`} tone="warning" href="/billing?filter=outstanding" />
            <StatCard label="Patients" value={summary.patients_total.toLocaleString("en-IN")} sub={`${summary.new_patients_this_month} new this month`} tone="accent" href="/patients" />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
            {/* Schedule */}
            <section className="xl:col-span-2 border border-line rounded-xl bg-surface">
              <div className="px-5 py-4 border-b border-line flex items-center justify-between">
                <h2 className="text-base font-semibold text-ink">Today&apos;s schedule</h2>
                <Link href="/appointments?new=1" className="text-sm text-clinical hover:underline">Book a visit</Link>
              </div>
              {schedule.length === 0 ? (
                <EmptyState icon={CalendarDays} title="Nothing booked today" action={<Button asChild size="sm"><Link href="/appointments?new=1">Book an appointment</Link></Button>}>
                  Walk-ins can be booked in a few seconds from the New button.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {schedule.map((a) => {
                    const start = new Date(a.start_time);
                    const end = new Date(a.end_time);
                    const isNow = start <= now && end > now && !["completed", "cancelled", "no_show"].includes(a.status);
                    const step = NEXT[a.status];
                    const dim = ["cancelled", "no_show"].includes(a.status);
                    return (
                      <li key={a.id} className={`flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3 ${isNow ? "bg-clinical/[0.05]" : ""} ${dim ? "opacity-50" : ""}`}>
                        <div className="w-[4.25rem] sm:w-[4.75rem] shrink-0">
                          <p className={`font-mono text-sm whitespace-nowrap ${isNow ? "text-clinical font-medium" : "text-ink"}`}>{formatTime(a.start_time)}</p>
                          <p className="font-mono text-[10px] text-muted">{Math.round((end.getTime() - start.getTime()) / 60000)} min</p>
                        </div>
                        <div className="flex-1 min-w-0">
                          <Link href={`/patients/${a.patient_id}`} className="text-sm font-medium text-ink hover:text-clinical truncate block">{a.patient_name}</Link>
                          <p className="text-xs text-muted truncate">{[a.reason, a.doctor_name].filter(Boolean).join(" · ") || "Appointment"}</p>
                          <div className="sm:hidden mt-1"><StatusBadge status={a.status} /></div>
                        </div>
                        <div className="hidden sm:block"><StatusBadge status={a.status} /></div>
                        <div className="sm:w-28 shrink-0 flex justify-end">
                          {step ? (
                            <Button size="sm" variant={a.status === "checked_in" || a.status === "in_progress" ? "default" : "outline"} disabled={busy === a.id} onClick={() => advance(a)}>
                              {step.label}
                            </Button>
                          ) : a.status === "completed" && canBill ? (
                            <Button asChild size="sm" variant="ghost">
                              <Link href={`/billing?new=1&patient=${a.patient_id}&appointment=${a.id}`}><ReceiptIndianRupee size={15} /> Bill</Link>
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Needs attention */}
            <section className="border border-line rounded-xl bg-surface self-start">
              <div className="px-5 py-4 border-b border-line flex items-center justify-between">
                <h2 className="text-base font-semibold text-ink">Needs attention</h2>
                {attentionCount > 0 && <span className="font-mono text-xs text-muted">{attentionCount}</span>}
              </div>
              {att && attentionCount === 0 ? (
                <EmptyState compact icon={BellRing} title="All clear">Nothing is waiting on you right now.</EmptyState>
              ) : att ? (
                <ul className="py-2">
                  {att.birthdays.map((b: any) => (
                    <AttentionRow key={`b-${b.id}`} icon={Cake} tone="bg-accent/10 text-accent" title={`${b.title}'s birthday`} detail={b.detail} href={`/patients/${b.patient_id}`}
                      action={b.phone && (
                        <a aria-label={`Send birthday wishes to ${b.title}`} target="_blank" rel="noreferrer"
                          href={`https://wa.me/${phoneForLinks(b.phone)}?text=${encodeURIComponent(`Dear ${firstName(b.title)}, wishing you a very happy birthday and a year of healthy smiles! — ${clinicName}`)}`}
                          className="w-8 h-8 rounded-lg border border-line flex items-center justify-center text-muted hover:text-success hover:border-success/40">
                          <MessageCircle size={15} />
                        </a>
                      )} />
                  ))}
                  {att.lab_ready.map((c: any) => (
                    <AttentionRow key={`lr-${c.id}`} icon={FlaskConical} tone="bg-clinical/10 text-clinical" title={c.title} detail="Back from lab — call to book fitting" href={`/patients/${c.patient_id}`}
                      action={c.phone && (
                        <a aria-label="Call patient" href={`tel:+${phoneForLinks(c.phone)}`} className="w-8 h-8 rounded-lg border border-line flex items-center justify-center text-muted hover:text-clinical hover:border-clinical/40">
                          <Phone size={15} />
                        </a>
                      )} />
                  ))}
                  {att.lab_overdue.map((c: any) => (
                    <AttentionRow key={`lo-${c.id}`} icon={TriangleAlert} tone="bg-danger/10 text-danger" title={c.title} detail={`Overdue · ${c.detail}`} href="/lab" />
                  ))}
                  {summary.outstanding_count > 0 && (
                    <AttentionRow icon={ReceiptIndianRupee} tone="bg-warning/10 text-warning" title={`${summary.outstanding_count} unpaid invoice${summary.outstanding_count === 1 ? "" : "s"}`}
                      detail={`${formatINR(summary.outstanding_total)} to collect`} href="/billing?filter=outstanding" />
                  )}
                  {att.low_stock.length > 0 && (
                    <AttentionRow icon={Package} tone="bg-warning/10 text-warning" title={`${att.low_stock.length} item${att.low_stock.length === 1 ? "" : "s"} running low`}
                      detail={att.low_stock.map((i: any) => i.title).join(", ")} href="/stocks" />
                  )}
                  {att.waitlist_waiting > 0 && (
                    <AttentionRow icon={Hourglass} tone="bg-ink/5 text-muted" title={`${att.waitlist_waiting} on the waitlist`} detail="Offer them any cancelled slot" href="/waitlist" />
                  )}
                  {att.recall_due > 0 && (
                    <AttentionRow icon={BellRing} tone="bg-ink/5 text-muted" title={`${att.recall_due} patient${att.recall_due === 1 ? "" : "s"} due for a check-up`} detail="Not seen in 6 months" href="/recalls" />
                  )}
                </ul>
              ) : (
                <RowsSkeleton rows={3} />
              )}
            </section>
          </div>

          {summary.revenue_trend?.length > 0 && <RevenueChart trend={summary.revenue_trend} />}
        </>
      ) : null}
    </div>
  );
}

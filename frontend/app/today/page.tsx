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
    <section className="border border-line rounded-xl bg-surface px-5 py-4">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Collections, last 7 days</h2>
          <p className="text-xs text-muted mt-0.5">
            <span className="tabular-nums text-ink">{formatINR(total)}</span> total · <span className="tabular-nums text-ink">{formatINR(total / 7)}</span> a day on average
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
                <span className="absolute left-1/2 -translate-x-1/2 tabular-nums text-2xs text-ink opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap"
                  style={{ bottom: `calc(${h}% + 4px)` }}>
                  {formatINR(t.revenue)}
                </span>
                <div className={`w-full rounded-[3px] transition-colors ${isToday ? "bg-clinical" : "bg-ink/[0.12] group-hover:bg-ink/25"}`} style={{ height: `${h}%` }} />
              </div>
              <span className={`text-xs ${isToday ? "text-ink" : "text-muted"}`}>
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
      <Icon size={16} strokeWidth={1.75} className={`shrink-0 ${tone}`} aria-hidden />
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-ink truncate">{title}</span>
        {detail && <span className="block text-xs text-muted truncate">{detail}</span>}
      </span>
    </>
  );
  return (
    <li className="flex items-center gap-2 px-2">
      {href ? <Link href={href} className="flex items-center gap-3 flex-1 min-w-0 px-2.5 py-2 rounded-md hover:bg-ink/[0.04]">{body}</Link> : <div className="flex items-center gap-3 flex-1 min-w-0 px-2.5 py-2">{body}</div>}
      {action}
    </li>
  );
}

// Written by the autopilot each morning (Settings -> AI); hidden when there isn't one.
function MorningBrief({ role }: { role?: string }) {
  const [brief, setBrief] = useState<{ date: string; text: string; today: boolean } | null>(null);
  useEffect(() => {
    if (role === "admin" || role === "doctor") api.aiBrief().then((r) => setBrief(r.brief)).catch(() => {});
  }, [role]);
  if (!brief) return null;
  const lines = brief.text.split("\n").map((l) => l.replace(/^\s*[-•*]\s*/, "").replace(/\*\*/g, "").trim()).filter(Boolean);
  const day = new Date(brief.date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  return (
    <section className="border border-line rounded-xl bg-surface px-5 py-4 mb-8">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">Morning brief</h2>
        <span className="text-xs text-muted">{brief.today ? day : `${day} (yesterday's)`}</span>
      </div>
      <ul className="mt-2.5 space-y-1.5">
        {lines.map((l, i) => (
          <li key={i} className="flex gap-2.5 text-[13.5px] text-ink leading-relaxed">
            <span className="text-faint select-none">·</span><span>{l}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function TodayPage() {
  const { toast } = useToast();
  const [summary, setSummary] = useState<any>(null);
  const [me, setMe] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api.dashboardSummary().then((s) => { setSummary(s); setError(null); }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    api.me().then(setMe).catch(() => {});
    const t = setInterval(load, 60_000); // keep the front desk view fresh
    window.addEventListener("dos:changed", load); // something was done from the assistant
    return () => { clearInterval(t); window.removeEventListener("dos:changed", load); };
  }, [load]);

  async function advance(a: any) {
    const step = NEXT[a.status];
    if (!step) return;
    setBusy(a.id);
    const setStatus = (status: string) => setSummary((s: any) => s && ({
      ...s, today_schedule: s.today_schedule.map((x: any) => (x.id === a.id ? { ...x, status } : x)),
    }));
    setStatus(step.status);
    try {
      await api.updateAppointment(a.id, { status: step.status });
      const verb = step.status === "checked_in" ? "checked in" : step.status === "in_progress" ? "is in the chair" : "visit complete";
      toast(`${firstName(a.patient_name)} ${verb}`, "success");
      load();
    } catch (e: any) {
      setStatus(a.status);
      toast(e.message, "error");
    } finally {
      setBusy(null);
    }
  }

  const now = new Date();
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
        title="Today"
        description={now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        actions={<Button asChild variant="outline"><Link href="/appointments"><CalendarDays size={16} /> Calendar</Link></Button>}
      />

      {error && !summary && (
        <div className="border border-line rounded-xl bg-surface px-6 py-12 text-center" role="alert">
          <p className="text-sm font-medium text-ink">Today&apos;s view couldn&apos;t load</p>
          <p className="text-sm text-muted mt-1">{error}</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => { setError(null); load(); }}>Try again</Button>
        </div>
      )}

      {!summary && !error ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)}</div>
      ) : summary ? (
        <>
          <MorningBrief role={me?.role} />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-8">
            <StatCard label="Visits today" value={`${done} of ${active.length}`} sub={waiting.length ? `${waiting.length} waiting now` : active.length ? "done so far" : "nothing booked yet"} href="/appointments" />
            <StatCard label="Collected today" value={formatINR(summary.revenue_today)} sub={`${formatINR(summary.revenue_this_month)} this month`} href="/billing" />
            <StatCard label="Outstanding" value={formatINR(summary.outstanding_total)} sub={`${summary.outstanding_count} unpaid invoice${summary.outstanding_count === 1 ? "" : "s"}`} tone="warning" href="/billing?filter=outstanding" />
            <StatCard label="Patients" value={summary.patients_total.toLocaleString("en-IN")} sub={`${summary.new_patients_this_month} new this month`} href="/patients" />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-6">
            {/* Schedule */}
            <section className="xl:col-span-2 border border-line rounded-xl bg-surface">
              <div className="px-4 sm:px-5 h-12 border-b border-line flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">Schedule</h2>
                <Link href="/appointments?new=1" className="text-[13px] font-medium text-clinical hover:underline">Book a visit</Link>
              </div>
              {schedule.length === 0 ? (
                <EmptyState icon={CalendarDays} title="Nothing booked today" action={<Button asChild size="sm"><Link href="/appointments?new=1">Book an appointment</Link></Button>}>
                  Walk-ins can be booked in seconds with the + button.
                </EmptyState>
              ) : (
                <ul className="divide-y divide-line">
                  {schedule.map((a) => {
                    const start = new Date(a.start_time);
                    const end = new Date(a.end_time);
                    const isNow = start <= now && end > now && !["completed", "cancelled", "no_show"].includes(a.status);
                    const step = NEXT[a.status];
                    // Cancelled / no-show: struck out and greyed, not faded, so it stays readable.
                    const dim = ["cancelled", "no_show"].includes(a.status);
                    return (
                      <li key={a.id} className={`relative flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3`}>
                        {isNow && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-clinical" title="Happening now" />}
                        <div className="w-[4.25rem] sm:w-[4.75rem] shrink-0">
                          <p className={`tabular-nums text-sm font-medium whitespace-nowrap ${dim ? "text-muted line-through" : isNow ? "text-clinical" : "text-ink"}`}>{formatTime(a.start_time)}</p>
                          <p className="tabular-nums text-xs text-faint">{Math.round((end.getTime() - start.getTime()) / 60000)} min</p>
                        </div>
                        <div className="flex-1 min-w-0">
                          <Link href={`/patients/${a.patient_id}`} className={`text-sm font-medium hover:underline underline-offset-2 truncate block ${dim ? "text-muted" : "text-ink"}`}>{a.patient_name}</Link>
                          <p className="text-xs text-muted truncate">{[a.reason, a.doctor_name].filter(Boolean).join(" · ") || "Appointment"}</p>
                          <div className="sm:hidden mt-1"><StatusBadge kind="appointment" status={a.status} /></div>
                        </div>
                        <div className="hidden sm:block"><StatusBadge kind="appointment" status={a.status} /></div>
                        <div className="sm:w-28 shrink-0 flex justify-end">
                          {step ? (
                            <Button size="sm" variant={a.status === "checked_in" || a.status === "in_progress" ? "default" : "outline"} disabled={busy === a.id} onClick={() => advance(a)}>
                              {step.label}
                            </Button>
                          ) : a.status === "completed" && a.invoice_id ? (
                            <Link href={`/billing?invoice=${a.invoice_id}`}
                              className={`text-[13px] hover:underline underline-offset-2 ${a.invoice_status === "paid" ? "text-muted" : "text-warning font-medium"}`}>
                              {a.invoice_status === "paid" ? "Paid" : "Payment due"}
                            </Link>
                          ) : a.status === "completed" && canBill ? (
                            <Button asChild size="sm" variant="outline">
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
              <div className="px-4 h-12 border-b border-line flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">Needs attention</h2>
                {attentionCount > 0 && <span className="tabular-nums text-xs text-muted">{attentionCount}</span>}
              </div>
              {att && attentionCount === 0 ? (
                <EmptyState compact title="All clear">Nothing is waiting on you right now.</EmptyState>
              ) : att ? (
                <ul className="py-1.5">
                  {att.birthdays.map((b: any) => (
                    <AttentionRow key={`b-${b.id}`} icon={Cake} tone="text-accent" title={`${b.title}'s birthday`} detail={b.detail} href={`/patients/${b.patient_id}`}
                      action={b.phone && (
                        <a aria-label={`Send birthday wishes to ${b.title}`} target="_blank" rel="noreferrer"
                          href={`https://wa.me/${phoneForLinks(b.phone)}?text=${encodeURIComponent(`Dear ${firstName(b.title)}, wishing you a very happy birthday and a year of healthy smiles. Warm regards, ${clinicName}`)}`}
                          className="w-8 h-8 mr-1 rounded-md flex items-center justify-center text-muted hover:text-success hover:bg-success/[0.08]">
                          <MessageCircle size={15} />
                        </a>
                      )} />
                  ))}
                  {att.lab_ready.map((c: any) => (
                    <AttentionRow key={`lr-${c.id}`} icon={FlaskConical} tone="text-clinical" title={c.title} detail="Back from the lab. Call to book the fitting" href={`/patients/${c.patient_id}`}
                      action={c.phone && (
                        <a aria-label="Call patient" href={`tel:+${phoneForLinks(c.phone)}`} className="w-8 h-8 mr-1 rounded-md flex items-center justify-center text-muted hover:text-clinical hover:bg-clinical/[0.08]">
                          <Phone size={15} />
                        </a>
                      )} />
                  ))}
                  {att.lab_overdue.map((c: any) => (
                    <AttentionRow key={`lo-${c.id}`} icon={TriangleAlert} tone="text-danger" title={c.title} detail={`Overdue · ${c.detail}`} href="/lab" />
                  ))}
                  {summary.outstanding_count > 0 && (
                    <AttentionRow icon={ReceiptIndianRupee} tone="text-warning" title={`${summary.outstanding_count} unpaid invoice${summary.outstanding_count === 1 ? "" : "s"}`}
                      detail={`${formatINR(summary.outstanding_total)} to collect`} href="/billing?filter=outstanding" />
                  )}
                  {att.low_stock.length > 0 && (
                    <AttentionRow icon={Package} tone="text-warning" title={`${att.low_stock.length} item${att.low_stock.length === 1 ? "" : "s"} running low`}
                      detail={att.low_stock.map((i: any) => i.title).join(", ")} href="/stocks" />
                  )}
                  {att.waitlist_waiting > 0 && (
                    <AttentionRow icon={Hourglass} tone="text-muted" title={`${att.waitlist_waiting} on the waitlist`} detail="Offer them any cancelled slot" href="/waitlist" />
                  )}
                  {att.recall_due > 0 && (
                    <AttentionRow icon={BellRing} tone="text-muted" title={`${att.recall_due} patient${att.recall_due === 1 ? "" : "s"} due for a check-up`} detail="Not seen in 6 months" href="/recalls" />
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

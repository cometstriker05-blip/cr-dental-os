"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import StatCard from "@/components/StatCard";
import StatusBadge from "@/components/StatusBadge";
import { StatCardSkeleton, RowsSkeleton, Skeleton } from "@/components/Skeleton";
import { FEATURE_CATEGORIES, featuresByCategory, type Tone } from "@/lib/features";
import { dayLabel, firstName, formatINR, formatTime } from "@/lib/format";

const CalIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>;
const CheckIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>;
const CashIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /></svg>;
const DebtIcon = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>;

const DOT: Record<Tone, string> = {
  primary: "bg-primary", clinical: "bg-clinical", accent: "bg-accent",
  success: "bg-success", warning: "bg-warning", danger: "bg-danger",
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
  const avg = total / (trend.length || 1);

  return (
    <div className="border border-line rounded-xl bg-surface shadow-card p-5">
      <div className="flex items-center justify-between mb-1 gap-3 flex-wrap">
        <h3 className="text-base font-medium text-ink">Revenue · last 7 days</h3>
        <div className="inline-flex rounded-lg border border-line p-0.5 text-xs" role="tablist" aria-label="Chart view">
          {(["daily", "cumulative"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`px-2.5 py-1 rounded-md capitalize transition-colors ${
                mode === m ? "bg-primary text-white" : "text-muted hover:text-ink"
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-baseline gap-4 mb-4 text-xs text-muted">
        <span>Total <span className="text-ink font-semibold">{formatINR(total)}</span></span>
        <span>Daily avg <span className="text-ink font-semibold">{formatINR(avg)}</span></span>
      </div>
      <div className="flex items-end gap-2 h-28" role="img" aria-label={`Revenue ${mode} chart, total ${formatINR(total)}`}>
        {data.map((t) => {
          const h = Math.max((t.revenue / max) * 100, 3);
          const label = new Date(t.date).toLocaleDateString(undefined, { weekday: "short" });
          return (
            <div key={t.date} className="flex-1 flex flex-col items-center gap-1.5 group">
              <div className="w-full flex items-end h-24">
                <div
                  className={`w-full rounded-t-md transition-all relative ${mode === "cumulative" ? "bg-clinical/70 group-hover:bg-clinical" : "bg-primary/70 group-hover:bg-primary"}`}
                  style={{ height: `${h}%` }}
                  title={`${label}: ${formatINR(t.revenue)}`}
                >
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] text-ink opacity-0 group-hover:opacity-100 whitespace-nowrap transition-opacity">
                    {formatINR(t.revenue)}
                  </span>
                </div>
              </div>
              <span className="text-[10px] text-muted">{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function QuickLaunch() {
  return (
    <div className="border border-line rounded-xl bg-surface shadow-card p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-base font-medium text-ink">Jump to a feature</h3>
        <Link href="/features" className="text-xs text-primary hover:underline">Browse all →</Link>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        {FEATURE_CATEGORIES.slice(0, 8).map((cat) => {
          const top = featuresByCategory(cat.id)[0];
          if (!top) return null;
          return (
            <Link
              key={cat.id}
              href={top.href}
              className="flex flex-col gap-1.5 border border-line rounded-lg p-3 hover:bg-paper hover:-translate-y-0.5 transition-all"
            >
              <span className="text-xl" aria-hidden="true">{top.icon}</span>
              <span className="text-xs font-medium text-ink leading-tight">{top.title}</span>
              <span className="flex items-center gap-1 text-[10px] text-muted">
                <span className={`w-1.5 h-1.5 rounded-full ${DOT[cat.tone]}`} />
                {cat.label}
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function UpcomingList({ appointments }: { appointments: any[] }) {
  if (appointments.length === 0) {
    return (
      <div className="px-5 py-10 text-center">
        <p className="text-sm text-muted">Nothing else on the books right now.</p>
        <Link href="/appointments?new=1" className="text-xs text-primary hover:underline mt-1 inline-block">Book an appointment →</Link>
      </div>
    );
  }
  let lastDay = "";
  return (
    <div>
      {appointments.map((a) => {
        const day = dayLabel(a.start_time);
        const showDay = day !== lastDay;
        lastDay = day;
        return (
          <div key={a.id}>
            {showDay && (
              <p className="px-5 pt-3 pb-1 text-[11px] uppercase tracking-wider text-muted font-medium">{day}</p>
            )}
            <Link
              href={`/patients/${a.patient_id}`}
              className="px-5 py-2.5 flex items-center gap-4 text-sm hover:bg-paper transition-colors"
            >
              <span className="w-16 shrink-0 text-ink font-medium tabular-nums">{formatTime(a.start_time)}</span>
              <div className="flex-1 min-w-0">
                <p className="text-ink font-medium truncate">{a.patient_name || "Patient"}</p>
                <p className="text-muted text-xs truncate">
                  {[a.reason, a.doctor_name].filter(Boolean).join(" · ") || "Appointment"}
                </p>
              </div>
              <StatusBadge status={a.status} />
            </Link>
          </div>
        );
      })}
    </div>
  );
}

export default function DashboardPage() {
  const [summary, setSummary] = useState<any>(null);
  const [me, setMe] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.dashboardSummary().then(setSummary).catch((e) => setError(e.message));
    api.me().then(setMe).catch(() => {});
  }, []);

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  })();
  const who = me ? (me.role === "doctor" ? `Dr. ${firstName(me.name)}` : firstName(me.name)) : "";

  return (
    <div>
      <h2 className="text-4xl md:text-5xl font-serif font-semibold text-ink tracking-tight mb-2 leading-[1.05]">CR Dental Care<br /><span className="text-primary">Command Center</span></h2>
      <p className="text-sm text-muted mb-8">
        {greeting}{who ? `, ${who}` : ""} — {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
      </p>

      {error && (
        <p className="text-sm text-danger mb-4 bg-danger/10 border border-danger/20 px-3 py-2 rounded-lg" role="alert">{error}</p>
      )}

      {!summary && !error ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10">
            {Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 border border-line rounded-xl bg-surface shadow-card">
              <div className="px-5 py-4 border-b border-line"><Skeleton className="h-4 w-40" /></div>
              <RowsSkeleton rows={4} />
            </div>
            <div className="border border-line rounded-xl bg-surface shadow-card p-5 space-y-3">
              <Skeleton className="h-4 w-28" />
              {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-4 w-32" />)}
            </div>
          </div>
        </>
      ) : summary ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <StatCard
              label="Today's Appointments"
              value={String(summary.todays_appointments)}
              sub={`${summary.checked_in_today} checked in`}
              icon={CalIcon}
              tone="primary"
              href="/appointments"
            />
            <StatCard
              label="Collected Today"
              value={formatINR(summary.revenue_today)}
              sub={`${formatINR(summary.revenue_this_month)} this month`}
              icon={CashIcon}
              tone="clinical"
              href="/billing"
            />
            <StatCard
              label="Outstanding"
              value={formatINR(summary.outstanding_total)}
              sub={`${summary.outstanding_count} unpaid invoice${summary.outstanding_count === 1 ? "" : "s"}`}
              icon={DebtIcon}
              tone="warning"
              href="/billing?filter=outstanding"
            />
            <StatCard
              label="Patients"
              value={summary.patients_total.toLocaleString("en-IN")}
              sub={`+${summary.new_patients_this_month} new this month`}
              icon={CheckIcon}
              tone="success"
              href="/patients"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            <div className="md:col-span-2 border border-line rounded-xl bg-surface shadow-card">
              <div className="px-5 py-4 border-b border-line flex items-center justify-between">
                <h3 className="text-base font-medium text-ink">Coming up</h3>
                <Link href="/appointments" className="text-xs text-primary hover:underline">Open calendar →</Link>
              </div>
              <UpcomingList appointments={summary.upcoming_appointments} />
            </div>

            <div className="flex flex-col gap-6">
              {summary.appointment_status_breakdown?.length > 0 && (
                <div className="border border-line rounded-xl bg-surface shadow-card p-5">
                  <h3 className="text-base font-medium text-ink mb-3">Today by status</h3>
                  <div className="space-y-2">
                    {summary.appointment_status_breakdown.map((s: any) => (
                      <Link key={s.status} href="/appointments" className="flex items-center justify-between text-sm hover:bg-paper -mx-2 px-2 py-1 rounded-md transition-colors">
                        <StatusBadge status={s.status} />
                        <span className="text-ink font-medium">{s.count}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="border border-line rounded-xl bg-surface shadow-card p-5">
                <h3 className="text-base font-medium text-ink mb-3">Quick actions</h3>
                <div className="flex flex-col gap-2">
                  <Link href="/patients?new=1" className="text-sm text-primary hover:underline">+ New patient</Link>
                  <Link href="/appointments?new=1" className="text-sm text-primary hover:underline">+ Book appointment</Link>
                  <Link href="/billing?new=1" className="text-sm text-primary hover:underline">+ Create invoice</Link>
                  <Link href="/stocks" className="text-sm text-primary hover:underline">+ Order stock</Link>
                  {me?.role === "admin" && <Link href="/staff" className="text-sm text-primary hover:underline">+ Add staff</Link>}
                </div>
              </div>
            </div>
          </div>

          {summary.revenue_trend?.length > 0 && (
            <div className="mb-8">
              <RevenueChart trend={summary.revenue_trend} />
            </div>
          )}

          <QuickLaunch />
        </>
      ) : null}
    </div>
  );
}

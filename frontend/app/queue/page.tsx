"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Clock, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import Avatar from "@/components/Avatar";
import { StatusLegend } from "@/components/Status";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { APPT, sinceLabel } from "@/lib/status";
import { ageFrom, dateKey, formatTime } from "@/lib/format";

type Appt = any;

function who(a: Appt) {
  const age = ageFrom(a.patient_dob);
  const sex = a.patient_gender ? a.patient_gender[0].toUpperCase() : "";
  return [age != null ? `${age}` : "", sex].filter(Boolean).join(" ");
}

function Alerts({ text }: { text?: string | null }) {
  if (!text) return null;
  return (
    <p className="mt-2 flex items-start gap-1.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200 px-2 py-1 text-xs dark:bg-rose-400/10 dark:text-rose-200 dark:border-rose-400/30">
      <ShieldAlert size={13} className="mt-px shrink-0" aria-hidden />
      <span className="line-clamp-2">{text}</span>
    </p>
  );
}

/** One column of the board, headed by its colour and icon. */
function Lane({ status, title, count, children }: { status: string; title: string; count: number; children: React.ReactNode }) {
  const t = APPT[status];
  const Icon = t.icon;
  return (
    <section className="min-w-0 flex flex-col">
      <header className="flex items-center gap-2 mb-2.5 px-0.5">
        <span className={`w-6 h-6 rounded-full flex items-center justify-center text-white ${t.dot}`}><Icon size={13} strokeWidth={2.4} /></span>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <span className="ml-auto text-xs tabular-nums text-muted">{count}</span>
      </header>
      <div className={`flex-1 rounded-xl p-2 space-y-2 border border-dashed ${count ? "border-transparent bg-ink/[0.025]" : "border-line"}`}>
        {count === 0 ? <p className="text-xs text-faint text-center py-6">No one</p> : children}
      </div>
    </section>
  );
}

export default function QueuePage() {
  const router = useRouter();
  const { toast } = useToast();
  const [me, setMe] = useState<any>(null);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [doctorId, setDoctorId] = useState<string>("");
  const [rows, setRows] = useState<Appt[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    api.me().then((u) => {
      setMe(u);
      if (u?.role === "doctor") setDoctorId(u.id);
    }).catch(() => {});
    api.listDoctors().then(setDoctors).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const params: Record<string, string> = { date_from: `${dateKey(today)}T00:00:00`, date_to: `${dateKey(tomorrow)}T00:00:00` };
    if (doctorId) params.doctor_id = doctorId;
    try {
      setRows(await api.listAppointments(params));
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setLoaded(true);
    }
  }, [doctorId, toast]);

  // The board follows the front desk on its own: new arrivals appear without a refresh.
  useEffect(() => {
    if (!me) return;
    load();
    const t = setInterval(() => { load(); setNow(Date.now()); }, 20_000);
    return () => clearInterval(t);
  }, [me, load]);

  const lanes = useMemo(() => {
    const by = (s: string) => rows.filter((a) => a.status === s);
    const waiting = by("checked_in").sort((a, b) => String(a.checked_in_at || a.start_time).localeCompare(String(b.checked_in_at || b.start_time)));
    const upcoming = rows.filter((a) => a.status === "scheduled" || a.status === "confirmed").sort((a, b) => a.start_time.localeCompare(b.start_time));
    return { chair: by("in_progress"), waiting, upcoming, done: by("completed").sort((a, b) => b.start_time.localeCompare(a.start_time)) };
  }, [rows]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const a of rows) c[a.status] = (c[a.status] || 0) + 1;
    return c;
  }, [rows]);

  async function move(a: Appt, status: string, then?: () => void) {
    setBusy(a.id);
    setRows((prev) => prev.map((x) => (x.id === a.id ? { ...x, status, updated_at: new Date().toISOString() } : x)));
    try {
      await api.updateAppointment(a.id, { status });
      then?.();
    } catch (e: any) {
      toast(e.message, "error");
      load();
    } finally {
      setBusy(null);
    }
  }

  // Opening the visit puts the patient in the chair and opens the writing pad.
  async function openVisit(a: Appt) {
    setBusy(a.id);
    try {
      const v = await api.startVisit(a.id);
      router.push(`/visit/${v.id}`);
    } catch (e: any) {
      toast(e.message, "error");
      setBusy(null);
    }
  }
  const callIn = openVisit;
  const finish = (a: Appt) => move(a, "completed", () => toast(`${a.patient_name} is done`, "success"));
  const nextUp = lanes.waiting[0];

  return (
    <div>
      <PageHeader
        title="My patients"
        description={new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        actions={
          me?.role !== "doctor" && doctors.length > 0 ? (
            <select aria-label="Doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}
              className="text-[13px] border border-line rounded-md px-2.5 h-9 bg-surface text-ink">
              <option value="">All doctors</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          ) : undefined
        }
      />

      <div className="mb-5">
        <StatusLegend counts={counts} order={["checked_in", "in_progress", "confirmed", "scheduled", "completed", "no_show"]} />
      </div>

      {/* In the chair: the one patient the doctor is with, large. */}
      {lanes.chair.map((a) => (
        <div key={a.id} className="mb-5 rounded-2xl bg-violet-600 text-white p-4 sm:p-5 shadow-[0_12px_32px_-12px_rgb(109_40_217/0.6)] flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <span className="relative">
              <Avatar name={a.patient_name} size={52} className="ring-4 ring-white/25" />
              <span className="absolute -right-0.5 -bottom-0.5 w-3.5 h-3.5 rounded-full bg-white pulse-dot text-white border-2 border-violet-600" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-white/75 font-medium">In the chair · {sinceLabel(a.updated_at, now)}</p>
              <p className="text-xl font-semibold truncate">{a.patient_name} <span className="text-white/70 font-normal text-base">{who(a)}</span></p>
              <p className="text-sm text-white/80 truncate">{a.reason || "Consultation"}</p>
              {a.patient_alerts && <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2 py-0.5 text-xs"><ShieldAlert size={13} /> {a.patient_alerts}</p>}
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button variant="outline" onClick={() => openVisit(a)} disabled={busy === a.id} className="bg-white/10 border-white/25 text-white hover:bg-white/20 hover:text-white">
              Open notes
            </Button>
            <Button onClick={() => finish(a)} disabled={busy === a.id} className="bg-white text-violet-700 hover:bg-white/90">
              <CheckCircle2 size={16} /> Finish visit
            </Button>
          </div>
        </div>
      ))}

      {lanes.chair.length === 0 && nextUp && (
        <button onClick={() => callIn(nextUp)} disabled={busy === nextUp.id}
          className="mb-5 w-full rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50 dark:bg-amber-400/10 p-4 flex items-center gap-3.5 text-left hover:bg-amber-100/70 dark:hover:bg-amber-400/15 transition-colors">
          <Avatar name={nextUp.patient_name} size={44} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">Chair is free · next waiting</p>
            <p className="text-base font-semibold text-ink truncate">{nextUp.patient_name} <span className="text-muted font-normal text-sm">{who(nextUp)}</span></p>
          </div>
          <span className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-amber-500 text-white text-sm font-semibold shrink-0">
            Call in <ArrowRight size={16} />
          </span>
        </button>
      )}

      {!loaded ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-48 rounded-xl bg-ink/[0.04] animate-pulse" />)}</div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr]">
          <Lane status="checked_in" title="Waiting" count={lanes.waiting.length}>
            {lanes.waiting.map((a, i) => {
              const mins = a.checked_in_at ? (now - new Date(a.checked_in_at).getTime()) / 60000 : 0;
              const late = mins > 20;
              return (
                <div key={a.id} className={`rounded-lg border bg-surface p-3 border-l-4 ${late ? "border-l-rose-500" : "border-l-amber-500"} border-line`}>
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 text-center text-xs font-semibold text-faint tabular-nums">{i + 1}</span>
                    <Avatar name={a.patient_name} size={32} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/patients/${a.patient_id}`} className="block text-sm font-semibold text-ink truncate hover:underline">{a.patient_name}</Link>
                      <p className="text-xs text-muted truncate">{[who(a), a.reason].filter(Boolean).join(" · ")}</p>
                    </div>
                    <span className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2 h-6 text-xs font-semibold tabular-nums ${late ? "bg-rose-100 text-rose-700 dark:bg-rose-400/15 dark:text-rose-200" : "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200"}`} title="Waiting for">
                      <Clock size={12} /> {sinceLabel(a.checked_in_at, now) || "now"}
                    </span>
                  </div>
                  <Alerts text={a.patient_alerts} />
                  <Button size="sm" variant="outline" className="w-full mt-2.5" disabled={busy === a.id} onClick={() => callIn(a)}>
                    Call in
                  </Button>
                </div>
              );
            })}
          </Lane>

          <Lane status="confirmed" title="Coming later" count={lanes.upcoming.length}>
            {lanes.upcoming.map((a) => {
              const t = APPT[a.status];
              return (
                <Link key={a.id} href={`/patients/${a.patient_id}`} className="flex items-center gap-2.5 rounded-lg border border-line bg-surface p-2.5 hover:border-lineStrong">
                  <span className={`shrink-0 w-14 text-center rounded-md py-1 text-xs font-semibold tabular-nums ${t.soft} border`}>{formatTime(a.start_time).replace(/\s?(am|pm)/i, "")}<span className="block text-[10px] font-medium opacity-70">{formatTime(a.start_time).slice(-2)}</span></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink truncate">{a.patient_name}</p>
                    <p className="text-xs text-muted truncate">{a.reason || "Consultation"}</p>
                  </div>
                  <t.icon size={15} className={t.text} aria-label={t.label} />
                </Link>
              );
            })}
          </Lane>

          <Lane status="completed" title="Seen today" count={lanes.done.length}>
            {lanes.done.map((a) => (
              <Link key={a.id} href={`/patients/${a.patient_id}`} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 hover:bg-surface">
                <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                <span className="text-sm text-ink/80 truncate flex-1">{a.patient_name}</span>
                <span className="text-xs text-faint tabular-nums">{formatTime(a.start_time)}</span>
              </Link>
            ))}
          </Lane>
        </div>
      )}
    </div>
  );
}

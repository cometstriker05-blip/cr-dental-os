"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check, CheckCheck, CircleAlert, ClipboardList, Clock, ExternalLink, FileCheck2, MessageCircle, Phone, Plus, RotateCw, ShieldAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import Modal from "@/components/Modal";
import Avatar from "@/components/Avatar";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { sinceLabel } from "@/lib/status";
import { WhatsAppIcon, useWhatsApp } from "@/components/WhatsAppSend";
import { dateKey, dayLabel, formatTime } from "@/lib/format";

/** WhatsApp's own ticks: one grey (sent), two grey (delivered), two blue (read), red (failed). */
function Ticks({ msg }: { msg?: any }) {
  const wa = useWhatsApp();
  if (!msg) return null;
  const s = msg.status;
  if (s === "manual") return (
    <button onClick={() => wa.open(msg)} className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-[#25d366] text-[#0b141a] text-xs font-semibold hover:bg-[#1fbe5b]">
      <WhatsAppIcon size={13} /> Send
    </button>
  );
  if (s === "opened") return <span title="Opened in WhatsApp to send" className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300"><WhatsAppIcon size={13} /> Sent from WhatsApp</span>;
  if (s === "failed") return <span title={msg.error || "Not sent"} className="inline-flex items-center gap-1 text-xs font-medium text-rose-600"><CircleAlert size={13} /> Not sent</span>;
  if (s === "read") return <span title="Read" className="inline-flex items-center gap-1 text-xs text-sky-600"><CheckCheck size={14} /> Read</span>;
  if (s === "delivered") return <span title="Delivered" className="inline-flex items-center gap-1 text-xs text-muted"><CheckCheck size={14} /> Delivered</span>;
  return <span title="Sent" className="inline-flex items-center gap-1 text-xs text-muted"><Check size={14} /> Sent</span>;
}

function ago(iso: string, now: number) {
  const l = sinceLabel(iso, now);
  return !l || l === "0m" ? "just now" : `${l} ago`;
}

function when(iso: string) {
  return `${dayLabel(iso)}, ${formatTime(iso)}`;
}

function NewBooking({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const wa = useWhatsApp();
  const [doctors, setDoctors] = useState<any[]>([]);
  const [f, setF] = useState({ name: "", phone: "", date: dateKey(new Date()), time: "", duration: 30, doctor_id: "", reason: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    api.listDoctors().then((d) => { setDoctors(d); setF((x) => ({ ...x, doctor_id: x.doctor_id || d[0]?.id || "" })); }).catch(() => {});
  }, [open]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const input = "w-full h-10 rounded-md border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-clinical/50 focus:ring-2 focus:ring-clinical/15";
  const label = "block text-xs font-medium text-muted mb-1";
  const reasons = ["Tooth pain", "Check-up", "Cleaning", "Root canal", "Braces", "Extraction"];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.time) return toast("Pick a time", "error");
    setBusy(true);
    try {
      const r = await api.createRequest({ name: f.name, phone: f.phone, start_time: `${f.date}T${f.time}:00`, duration: Number(f.duration), doctor_id: f.doctor_id, reason: f.reason || undefined });
      wa.deliver(r.message, `Form sent to ${f.name.split(" ")[0]} on WhatsApp`);
      setF({ ...f, name: "", phone: "", time: "", reason: "" });
      onSaved();
      onClose();
    } catch (err: any) { toast(err.message, "error"); }
    setBusy(false);
  }

  return (
    <Modal open={open} onClose={onClose} title="Phone booking">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-muted -mt-1">Take only the name and number. The patient fills the rest on WhatsApp.</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={label}>Name</label><input required autoFocus value={f.name} onChange={set("name")} className={input} /></div>
          <div><label className={label}>Mobile</label><input required inputMode="tel" value={f.phone} onChange={set("phone")} placeholder="98400 12345" className={input} /></div>
          <div><label className={label}>Day</label><input type="date" required value={f.date} onChange={set("date")} className={input} /></div>
          <div><label className={label}>Time</label><input type="time" required step={900} value={f.time} onChange={set("time")} className={input} /></div>
          <div>
            <label className={label}>Doctor</label>
            <select value={f.doctor_id} onChange={set("doctor_id")} className={input}>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </div>
          <div>
            <label className={label}>Length</label>
            <select value={f.duration} onChange={set("duration")} className={input}>{[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} min</option>)}</select>
          </div>
        </div>
        <div>
          <label className={label}>Reason (optional)</label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {reasons.map((r) => (
              <button key={r} type="button" onClick={() => setF({ ...f, reason: r })}
                className={`h-7 px-2.5 rounded-full border text-xs ${f.reason === r ? "bg-sky-600 border-sky-600 text-white" : "border-line text-ink/80 hover:border-lineStrong"}`}>{r}</button>
            ))}
          </div>
          <input value={f.reason} onChange={set("reason")} className={input} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}><MessageCircle size={16} /> Book and send form</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function RequestsPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [mode, setMode] = useState<"api" | "manual" | null>(null);
  const wa = useWhatsApp();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<any | null>(null);
  const [newTime, setNewTime] = useState({ date: "", time: "" });
  const [now, setNow] = useState(Date.now());

  const load = useCallback(() => {
    api.listRequests().then(setRows).catch((e) => toast(e.message, "error"));
    setNow(Date.now());
  }, [toast]);
  useEffect(() => {
    load();
    api.whatsappStatus().then((s) => setMode(s.mode)).catch(() => {});
    const t = setInterval(load, 20_000); // forms arrive while the desk is busy
    return () => clearInterval(t);
  }, [load]);

  async function act(id: string, fn: () => Promise<any>, ok: string) {
    setBusy(id);
    try {
      const r = await fn();
      wa.deliver(r?.message, ok);
      load();
    } catch (e: any) { toast(e.message, "error"); }
    setBusy(null);
  }

  const waiting = (rows || []).filter((r) => !r.submitted_at);
  const ready = (rows || []).filter((r) => r.submitted_at);

  return (
    <div>
      <PageHeader
        title="Requests"
        description="Phone bookings waiting for the patient's form, then for you to confirm."
        actions={<Button onClick={() => setAdding(true)}><Plus size={16} /> Phone booking</Button>}
      />

      {mode === "manual" && (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 dark:bg-emerald-400/10 dark:text-emerald-100 dark:border-emerald-400/25">
          <span className="text-[#25d366]"><WhatsAppIcon size={18} /></span>
          <p>Messages open in this device&apos;s WhatsApp, ready to send. Press Send there.</p>
        </div>
      )}

      {rows === null ? (
        <div className="grid gap-5 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-56 rounded-xl bg-ink/[0.04] animate-pulse" />)}</div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2 items-start">
          {/* Form is in: the desk's turn */}
          <section>
            <header className="flex items-center gap-2 mb-2.5">
              <span className="w-6 h-6 rounded-full bg-sky-500 text-white flex items-center justify-center"><FileCheck2 size={13} /></span>
              <h2 className="text-sm font-semibold text-ink">Ready to confirm</h2>
              <span className="ml-auto text-xs text-muted tabular-nums">{ready.length}</span>
            </header>
            <div className="space-y-2.5">
              {ready.length === 0 && <p className="rounded-xl border border-dashed border-line py-10 text-center text-sm text-faint">No forms waiting for you</p>}
              {ready.map((r) => {
                const a = r.answers || {};
                return (
                  <div key={r.appointment_id} className="rounded-xl border border-line border-l-4 border-l-sky-500 bg-surface p-4">
                    <div className="flex items-start gap-3">
                      <Avatar name={r.patient_name} size={40} />
                      <div className="min-w-0 flex-1">
                        <Link href={`/patients/${r.patient_id}`} className="font-semibold text-ink hover:underline">{r.patient_name}</Link>
                        <p className="text-xs text-muted">{[a.age ? `${a.age} yrs` : null, a.gender, a.area, r.phone].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold text-ink tabular-nums">{when(r.start_time)}</p>
                        <p className="text-xs text-muted">{r.doctor_name}</p>
                      </div>
                    </div>
                    <p className="mt-3 text-sm text-ink"><span className="text-muted">Problem: </span>{a.reason || r.reason || "Not given"}</p>
                    {(r.allergies || r.medical_history) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {r.allergies && <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 text-rose-800 px-2 py-0.5 text-xs font-medium dark:bg-rose-400/15 dark:text-rose-200"><ShieldAlert size={12} /> Allergic to {r.allergies}</span>}
                        {r.medical_history && <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 text-amber-800 px-2 py-0.5 text-xs dark:bg-amber-400/15 dark:text-amber-200">{r.medical_history}</span>}
                      </div>
                    )}
                    {r.offered_time && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 dark:bg-sky-400/10 dark:border-sky-400/25">
                        <Clock size={14} className="text-sky-600" />
                        <p className="text-sm text-sky-900 dark:text-sky-100 flex-1">Offered <span className="font-semibold">{when(r.offered_time)}</span>. Did they reply YES?</p>
                        <Button size="sm" variant="outline" disabled={busy === r.appointment_id}
                          onClick={() => act(r.appointment_id, () => api.acceptOfferedTime(r.appointment_id, r.offered_time), "Moved and confirmed")}>
                          They said yes
                        </Button>
                      </div>
                    )}
                    <p className="mt-2 text-xs text-faint">{r.filled_by === "desk" ? "Filled at the desk" : "Filled by the patient"} {ago(r.submitted_at, now)}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white" disabled={busy === r.appointment_id}
                        onClick={() => act(r.appointment_id, () => api.confirmRequest(r.appointment_id), `${r.patient_name.split(" ")[0]} confirmed on WhatsApp`)}>
                        <Check size={15} /> Confirm
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => { setSuggest(r); setNewTime({ date: r.start_time.slice(0, 10), time: "" }); }}><Clock size={15} /> Other time</Button>
                      <Button asChild size="sm" variant="ghost"><a href={`tel:${r.phone}`}><Phone size={15} /> Call</a></Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Waiting on the patient */}
          <section>
            <header className="flex items-center gap-2 mb-2.5">
              <span className="w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center"><ClipboardList size={13} /></span>
              <h2 className="text-sm font-semibold text-ink">Waiting for the form</h2>
              <span className="ml-auto text-xs text-muted tabular-nums">{waiting.length}</span>
            </header>
            <div className="space-y-2">
              {waiting.length === 0 && <p className="rounded-xl border border-dashed border-line py-10 text-center text-sm text-faint">Everyone has filled their form</p>}
              {waiting.map((r) => {
                const mins = (now - new Date(r.sent_at).getTime()) / 60000;
                return (
                  <div key={r.appointment_id} className={`rounded-xl border border-line border-l-4 bg-surface p-3 ${mins > 120 ? "border-l-rose-400" : "border-l-amber-400"}`}>
                    <div className="flex items-center gap-3">
                      <Avatar name={r.patient_name} size={34} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink truncate">{r.patient_name}</p>
                        <p className="text-xs text-muted truncate">{when(r.start_time)} · {r.doctor_name}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <Ticks msg={r.last_message} />
                        <p className="text-[11px] text-faint">{r.last_message?.status === "manual" ? "not sent yet" : `sent ${ago(r.sent_at, now)}`}</p>
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Button asChild size="sm" variant="outline">
                        <a href={`/f/${r.form_token}?desk=1`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Fill for patient</a>
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy === r.appointment_id}
                        onClick={() => act(r.appointment_id, () => api.resendRequestForm(r.appointment_id), "Form sent again")}>
                        <RotateCw size={14} /> Send again
                      </Button>
                      <Button asChild size="sm" variant="ghost"><a href={`tel:${r.phone}`}><Phone size={14} /> Call</a></Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      <NewBooking open={adding} onClose={() => setAdding(false)} onSaved={load} />

      <Modal open={!!suggest} onClose={() => setSuggest(null)} title={`Offer ${suggest?.patient_name?.split(" ")[0] || ""} another time`}
        footer={<>
          <Button variant="outline" onClick={() => setSuggest(null)}>Cancel</Button>
          <Button disabled={!newTime.date || !newTime.time || busy === suggest?.appointment_id} onClick={async () => {
            const r = suggest;
            await act(r.appointment_id, () => api.suggestRequestTime(r.appointment_id, `${newTime.date}T${newTime.time}:00`), "Sent. They can tap Yes on WhatsApp");
            setSuggest(null);
          }}>Send on WhatsApp</Button>
        </>}>
        <p className="text-sm text-muted mb-3">They get the new time with &ldquo;Yes, that works&rdquo; and &ldquo;Please call me&rdquo; buttons. Tapping Yes confirms it on its own.</p>
        <div className="grid grid-cols-2 gap-3">
          <input type="date" value={newTime.date} onChange={(e) => setNewTime({ ...newTime, date: e.target.value })} className="h-10 rounded-md border border-line bg-surface px-3 text-sm" />
          <input type="time" step={900} value={newTime.time} onChange={(e) => setNewTime({ ...newTime, time: e.target.value })} className="h-10 rounded-md border border-line bg-surface px-3 text-sm" />
        </div>
      </Modal>
    </div>
  );
}

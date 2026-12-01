"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft, CheckCircle2, FileText, Keyboard, Loader2, PenLine, Plus, Send, ShieldAlert, Sparkles, Trash2, TriangleAlert,
} from "lucide-react";
import { api, getToken } from "@/lib/api";
import Avatar from "@/components/Avatar";
import { InkPad, type InkHandle } from "@/components/InkPad";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { FAVOURITES, clash, type RxLine } from "@/lib/rx";
import { ageFrom } from "@/lib/format";
import { WhatsAppIcon, useWhatsApp } from "@/components/WhatsAppSend";

type Notes = { complaint: string; findings: string; treatment: string; advice: string; next_visit: string; rx: RxLine[] };
const EMPTY: Notes = { complaint: "", findings: "", treatment: "", advice: "", next_visit: "", rx: [] };
const NEXT_CHIPS = ["After 3 days", "After 1 week", "After 2 weeks", "After 1 month", "Only if pain persists"];

function Field({ label, value, onChange, rows = 2, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-muted">{label}</span>
      <textarea rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-clinical/50 focus:ring-2 focus:ring-clinical/15 outline-none resize-y" />
    </label>
  );
}

export default function VisitPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const wa = useWhatsApp();
  const pad = useRef<InkHandle>(null);
  const [visit, setVisit] = useState<any>(null);
  const [notes, setNotes] = useState<Notes>(EMPTY);
  const [mode, setMode] = useState<"write" | "type">("write");
  const [unsure, setUnsure] = useState<string[]>([]);
  const [busy, setBusy] = useState<"" | "read" | "save" | "sign">("");
  const [padEmpty, setPadEmpty] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const v = await api.getVisit(id);
      setVisit(v);
      setNotes({
        complaint: v.complaint || "", findings: v.findings || "", treatment: v.treatment || "",
        advice: v.advice || "", next_visit: v.next_visit || "", rx: v.rx || [],
      });
      if (!v.ink && (v.findings || v.treatment)) setMode("type");
    } catch (e: any) {
      setError(e.message);
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const set = (k: keyof Notes) => (v: any) => setNotes((n) => ({ ...n, [k]: v }));
  const alerts = [visit?.patient?.allergies, visit?.patient?.conditions].filter(Boolean).join("; ");
  const payload = (withInk = true) => ({ ...notes, ink: withInk ? pad.current?.toPng() ?? undefined : undefined });

  async function save() {
    setBusy("save");
    try {
      await api.saveVisit(id, payload());
      toast("Draft saved", "success");
    } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  }

  async function read() {
    const png = pad.current?.toPng();
    if (!png) return toast("Write something on the pad first", "error");
    setBusy("read");
    try {
      const r = await api.readVisitInk(id, png);
      setNotes((n) => ({
        complaint: r.complaint || n.complaint, findings: r.findings || n.findings, treatment: r.treatment || n.treatment,
        advice: r.advice || n.advice, next_visit: r.next_visit || n.next_visit,
        rx: (r.rx || []).length ? r.rx.map((x: any) => ({ drug: x.drug || "", dose: x.dose || "", when: x.when || "", days: String(x.days || "") })) : n.rx,
      }));
      setUnsure(r.unsure || []);
      toast("Read. Check the typed notes before signing.", "success");
    } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  }

  async function sign() {
    setBusy("sign");
    try {
      const r = await api.signVisit(id, payload());
      if (r.message) wa.deliver(r.message, "Signed. Prescription sent on WhatsApp");
      else toast("Signed and filed", "success");
      load();
    } catch (e: any) { toast(e.message, "error"); }
    setBusy("");
  }

  function addRx(line?: RxLine) {
    const row = line ? { drug: line.drug, dose: line.dose, when: line.when, days: line.days } : { drug: "", dose: "", when: "", days: "" };
    setNotes((n) => ({ ...n, rx: [...n.rx, row] }));
  }

  if (error) return <p className="text-sm text-danger py-10 text-center">{error}</p>;
  if (!visit) return <div className="py-24 flex justify-center"><Loader2 className="animate-spin text-faint" /></div>;
  const p = visit.patient;
  const age = ageFrom(p.dob);
  const signed = !!visit.signed_at;

  return (
    <div className="pb-24">
      {/* Who is in the chair */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <Button variant="ghost" size="icon" onClick={() => router.push("/queue")} aria-label="Back to my patients"><ArrowLeft size={18} /></Button>
        <Avatar name={p.name} size={44} />
        <div className="min-w-0 flex-1">
          <Link href={`/patients/${p.id}`} className="text-lg font-semibold text-ink hover:underline underline-offset-2">{p.name}</Link>
          <p className="text-sm text-muted">{[age != null ? `${age} yrs` : null, p.gender, visit.reason].filter(Boolean).join(" · ")}</p>
        </div>
        {signed ? (
          <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-emerald-600 text-white text-sm font-medium"><CheckCircle2 size={15} /> Signed</span>
        ) : (
          <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-violet-600 text-white text-sm font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-white pulse-dot text-white" /> In the chair
          </span>
        )}
      </div>

      {(p.allergies || p.conditions || p.medicines) && (
        <div className="flex flex-wrap gap-2 mb-5">
          {p.allergies && <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 text-white px-3 py-1.5 text-sm font-medium"><ShieldAlert size={15} /> Allergic to {p.allergies}</span>}
          {p.conditions && <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 px-3 py-1.5 text-sm dark:bg-amber-400/15 dark:text-amber-100 dark:border-amber-400/30"><TriangleAlert size={15} /> {p.conditions}</span>}
          {p.medicines && <span className="inline-flex items-center gap-1.5 rounded-lg bg-ink/[0.05] text-ink/80 px-3 py-1.5 text-sm">On {p.medicines}</span>}
        </div>
      )}

      {signed ? (
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <div className="border border-line rounded-xl bg-surface p-5 space-y-4">
            {[["Complaint", visit.complaint], ["Findings", visit.findings], ["Treatment", visit.treatment]].map(([l, v]) => v && (
              <div key={l}><p className="text-xs font-medium text-muted">{l}</p><p className="text-sm text-ink whitespace-pre-wrap">{v}</p></div>
            ))}
            {visit.rx?.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted mb-1">Prescription</p>
                <ol className="space-y-1.5">
                  {visit.rx.map((r: RxLine, i: number) => (
                    <li key={i} className="text-sm"><span className="font-medium text-ink">{r.drug}</span> <span className="text-muted">{[r.dose, r.when, r.days ? `${r.days} days` : ""].filter(Boolean).join(" · ")}</span></li>
                  ))}
                </ol>
              </div>
            )}
            {[["Advice", visit.advice], ["Next visit", visit.next_visit]].map(([l, v]) => v && (
              <div key={l}><p className="text-xs font-medium text-muted">{l}</p><p className="text-sm text-ink">{v}</p></div>
            ))}
          </div>
          <div className="space-y-3">
            <WaState msg={visit.rx_message} hasRx={visit.rx?.length > 0} />
            <Button variant="outline" className="w-full" onClick={() => openPdf(id)}><FileText size={16} /> Open prescription PDF</Button>
            <Button className="w-full" onClick={() => router.push("/queue")}>Back to my patients</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 mb-3">
            <div className="inline-flex rounded-lg bg-ink/[0.05] p-0.5" role="tablist">
              {([["write", "Handwrite", PenLine], ["type", "Type", Keyboard]] as const).map(([k, l, I]) => (
                <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
                  className={`h-8 px-3 rounded-md text-sm inline-flex items-center gap-1.5 ${mode === k ? "bg-surface text-ink shadow-xs font-medium" : "text-muted hover:text-ink"}`}>
                  <I size={15} /> {l}
                </button>
              ))}
            </div>
            {mode === "write" && (
              <Button className="ml-auto bg-violet-600 hover:bg-violet-700 text-white" onClick={read} disabled={busy !== "" || padEmpty}>
                {busy === "read" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} {busy === "read" ? "Reading… about 10 seconds" : "Read handwriting"}
              </Button>
            )}
          </div>

          <div className={`grid gap-5 ${mode === "write" ? "xl:grid-cols-[1.25fr_1fr]" : ""}`}>
            {/* The pad stays mounted so switching tabs never loses the ink. */}
            <div className={mode === "write" ? "min-w-0" : "hidden"}>
              <InkPad ref={pad} initial={visit.ink} onChange={setPadEmpty} />
            </div>

            <div className="space-y-4 min-w-0">
              {unsure.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-400/10 dark:text-amber-100 dark:border-amber-400/30">
                  <p className="font-medium flex items-center gap-1.5"><TriangleAlert size={14} /> Check these words</p>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">{unsure.map((u) => <span key={u} className="rounded-md bg-white/70 dark:bg-white/10 px-2 py-0.5 text-xs">{u}</span>)}</div>
                </div>
              )}
              <Field label="Complaint" value={notes.complaint} onChange={set("complaint")} placeholder="c/o pain lower left, 3 days" />
              <Field label="Findings" value={notes.findings} onChange={set("findings")} placeholder="36 deep caries, tender on percussion" />
              <Field label="Treatment done" value={notes.treatment} onChange={set("treatment")} placeholder="36 access opening, BMP" />

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted">Prescription</span>
                  <button type="button" onClick={() => addRx()} className="text-xs font-medium text-clinical inline-flex items-center gap-1 hover:underline"><Plus size={13} /> Add line</button>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-1.5 mb-2">
                  {FAVOURITES.map((f) => {
                    const bad = f.avoid && f.avoid.test(alerts);
                    return (
                      <button key={f.short} type="button" onClick={() => addRx(f)} title={bad ? `Careful: ${f.why}` : f.drug}
                        className={`h-7 px-2.5 rounded-full border text-xs inline-flex items-center gap-1 ${bad ? "border-rose-300 bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-200 dark:border-rose-400/30" : "border-line text-ink/80 hover:border-lineStrong hover:bg-ink/[0.03]"}`}>
                        {bad && <ShieldAlert size={12} />}{f.short}
                      </button>
                    );
                  })}
                </div>
                <datalist id="drugs">{FAVOURITES.map((f) => <option key={f.drug} value={f.drug} />)}</datalist>
                <div className="space-y-2">
                  {notes.rx.map((r, i) => {
                    const warn = clash(r.drug, alerts);
                    const upd = (k: keyof RxLine) => (e: React.ChangeEvent<HTMLInputElement>) =>
                      set("rx")(notes.rx.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)));
                    const input = "w-full min-w-0 h-9 rounded-md border border-line bg-surface px-2.5 text-sm text-ink placeholder:text-faint outline-none focus:border-clinical/50";
                    return (
                      <div key={i} className={`rounded-lg border p-2 ${warn ? "border-rose-300 bg-rose-50/60 dark:bg-rose-400/10 dark:border-rose-400/30" : "border-line"}`}>
                        <div className="flex gap-2">
                          <input list="drugs" value={r.drug} onChange={upd("drug")} placeholder="Medicine" className={`${input} flex-1 min-w-0 font-medium`} />
                          <button type="button" onClick={() => set("rx")(notes.rx.filter((_, j) => j !== i))} aria-label="Remove" className="w-9 h-9 rounded-md text-faint hover:text-danger hover:bg-danger/[0.06] flex items-center justify-center"><Trash2 size={15} /></button>
                        </div>
                        <div className="grid grid-cols-[1fr_1.6fr_0.8fr] gap-2 mt-2">
                          <input value={r.dose || ""} onChange={upd("dose")} placeholder="Dose" className={input} />
                          <input value={r.when || ""} onChange={upd("when")} placeholder="1-0-1 after food" className={input} />
                          <input value={r.days || ""} onChange={upd("days")} placeholder="Days" inputMode="numeric" className={input} />
                        </div>
                        {warn && <p className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-center gap-1"><ShieldAlert size={12} /> {warn}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>

              <Field label="Advice" value={notes.advice} onChange={set("advice")} rows={2} placeholder="Avoid hard food on the left side" />
              <div>
                <span className="text-xs font-medium text-muted">Next visit</span>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {NEXT_CHIPS.map((c) => (
                    <button key={c} type="button" onClick={() => set("next_visit")(c)}
                      className={`h-7 px-2.5 rounded-full border text-xs ${notes.next_visit === c ? "border-sky-500 bg-sky-500 text-white" : "border-line text-ink/80 hover:border-lineStrong"}`}>{c}</button>
                  ))}
                </div>
                <input value={notes.next_visit} onChange={(e) => set("next_visit")(e.target.value)} placeholder="Or write it"
                  className="mt-2 h-9 w-full rounded-md border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-clinical/50" />
              </div>
            </div>
          </div>

          <div className="fixed bottom-0 right-0 left-0 lg:left-[232px] z-30 border-t border-line bg-surface/95 backdrop-blur px-4 sm:px-6 py-3 flex items-center gap-3">
            <p className="text-xs text-muted hidden sm:block flex-1">
              Signing files the notes, ends the visit and sends the prescription to {p.name.split(" ")[0]}&apos;s WhatsApp.
            </p>
            <Button variant="outline" onClick={save} disabled={busy !== ""} className="ml-auto sm:ml-0">
              {busy === "save" && <Loader2 size={15} className="animate-spin" />} Save draft
            </Button>
            <Button onClick={sign} disabled={busy !== ""} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              {busy === "sign" ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Sign and send
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function WaState({ msg, hasRx }: { msg: any; hasRx: boolean }) {
  const wa = useWhatsApp();
  if (!hasRx) return <p className="text-sm text-muted">No medicines, so nothing was sent on WhatsApp.</p>;
  if (msg?.status === "manual") return (
    <button onClick={() => wa.open(msg)} className="w-full h-11 rounded-lg bg-[#25d366] hover:bg-[#1fbe5b] text-[#0b141a] font-semibold inline-flex items-center justify-center gap-2">
      <WhatsAppIcon size={18} /> Send prescription on WhatsApp
    </button>
  );
  const tone = !msg ? "bg-ink/[0.04] text-muted" :
    msg.status === "failed" ? "bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-400/10 dark:text-rose-100" :
    msg.status === "read" ? "bg-sky-50 text-sky-800 border border-sky-200 dark:bg-sky-400/10 dark:text-sky-100" :
    "bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-100";
  const text = !msg ? "Not sent" : msg.status === "failed" ? `WhatsApp didn't go: ${msg.error}` :
    msg.status === "opened" ? "Opened in WhatsApp to send" :
    msg.status === "read" ? "Patient has read the prescription" : msg.status === "delivered" ? "Delivered to the patient's WhatsApp" : "Sent on WhatsApp";
  return (
    <div className="space-y-2">
      <p className={`rounded-lg px-3 py-2 text-sm ${tone}`}>{text}</p>
      {msg?.status === "opened" && msg.manual_url && (
        <button onClick={() => wa.open(msg)} className="text-xs font-medium text-clinical hover:underline">Open in WhatsApp again</button>
      )}
    </div>
  );
}

async function openPdf(id: string) {
  const res = await fetch(`/api/visits/${id}/prescription.pdf`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) return;
  window.open(URL.createObjectURL(await res.blob()), "_blank");
}

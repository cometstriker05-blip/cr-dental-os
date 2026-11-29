"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, Check, FileText, FlaskConical, Monitor, PenLine, Plus, Sparkles, Trash2, Type } from "lucide-react";
import { InkPad, type InkHandle } from "@/components/InkPad";
import { Dialog, useAction, useToast } from "@/components/client";
import { Alerts, Badge, Button, Card, CardHeader, Field, LinkButton, cx } from "@/components/ui";
import { inr, sexLabel } from "@/lib/format";
import { clashes } from "@/lib/safety";
import type { RxItem, WorkItem } from "@/lib/db/schema";
import { addImage, readInk, saveVisit, sendToLab, signVisit, type VisitFields } from "../actions";

type Med = { name: string; short: string; dose: string; days: string; group: string | null };
type Props = {
  visit: VisitFields & { id: number; status: string; docToken: string | null; hasInk: boolean };
  patient: { id: number; name: string; age: number | null; sex: string | null; opNo: string | null; alerts: string[]; medicines: string | null; guardian: string | null };
  reason: string;
  history: { id: number; when: string; findings: string; treatment: string; nextVisit: string }[];
  images: { id: number; label: string; when: string }[];
  meds: Med[];
  procs: { name: string; fee: number }[];
  due: number;
  ai: boolean;
};

const NEXT = ["1 week", "2 weeks", "1 month", "6 months", "Only if needed"];

export function VisitEditor({ visit, patient, reason, history, images, meds, procs, due, ai }: Props) {
  const router = useRouter();
  const toast = useToast();
  const { run, pending } = useAction();
  const pad = useRef<InkHandle>(null);
  const signed = visit.status === "signed";
  const [mode, setMode] = useState<"write" | "type">(signed ? "type" : "write");
  const [padEmpty, setPadEmpty] = useState(true);
  const [reading, startReading] = useTransition();
  const [readNote, setReadNote] = useState("");
  const [unsure, setUnsure] = useState<string[]>([]);
  const [f, setF] = useState<VisitFields>({
    complaint: visit.complaint, findings: visit.findings, treatment: visit.treatment, advice: visit.advice, nextVisit: visit.nextVisit,
    rx: visit.rx.length ? visit.rx : [], work: visit.work.length ? visit.work : [],
  });
  const [labOpen, setLabOpen] = useState(false);
  const set = <K extends keyof VisitFields>(k: K, v: VisitFields[K]) => setF((x) => ({ ...x, [k]: v }));
  const warn = useMemo(() => clashes(patient.alerts, f.rx.map((r) => r.drug), meds), [patient.alerts, f.rx, meds]);
  const total = f.work.reduce((n, w) => n + (Number(w.fee) || 0), 0);
  const filled = !!(f.complaint || f.findings || f.treatment || f.rx.length || f.work.length);

  const read = () => {
    const png = pad.current?.toPng();
    if (!png) { toast("Write something on the page first", "error"); return; }
    setReadNote("");
    startReading(async () => {
      const r = await readInk(visit.id, png);
      if (!r.ok) { setReadNote(r.error); setMode("type"); return; }
      const x = r.reading;
      setF({ complaint: x.complaint, findings: x.findings, treatment: x.treatment, advice: x.advice, nextVisit: x.nextVisit, rx: x.rx, work: x.work });
      setUnsure(x.unsure.filter(Boolean));
      setMode("type");
    });
  };

  const addMed = (m?: Med) => set("rx", [...f.rx, m ? { drug: m.name, dose: m.dose, days: m.days } : { drug: "", dose: "", days: "" }]);
  const setRx = (i: number, patch: Partial<RxItem>) => set("rx", f.rx.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setWork = (i: number, patch: Partial<WorkItem>) => set("work", f.work.map((w, j) => (j === i ? { ...w, ...patch } : w)));

  if (signed) return <SignedView visit={visit} patient={patient} f={f} />;

  return (
    <div className="pb-24">
      {/* Patient strip */}
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3 mb-5">
        <div className="min-w-0 flex-1">
          <Link href="/queue" className="text-[13px] text-muted hover:text-ink">← Patients today</Link>
          <h1 className="text-[22px] font-semibold tracking-[-0.015em] mt-1">{patient.name}</h1>
          <p className="text-[13.5px] text-muted mt-0.5">
            {[patient.age != null && `${patient.age} yrs`, sexLabel(patient.sex), patient.opNo ?? "New patient", reason, patient.guardian && `with ${patient.guardian}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <Alerts alerts={patient.alerts} />
          {patient.medicines && <span className="text-xs text-muted">Takes: {patient.medicines}</span>}
          {due > 0 && <span className="text-xs text-amber">Balance due {inr(due)}</span>}
        </div>
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1fr)_300px] gap-5 items-start">
        <div className="flex flex-col gap-5 min-w-0">
          {/* Write / type */}
          <Card>
            <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
              <div className="inline-flex rounded-lg bg-sunken p-0.5">
                {([["write", "Handwrite", PenLine], ["type", "Notes", Type]] as const).map(([k, l, Icon]) => (
                  <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k}
                    className={cx("h-8 px-3 rounded-md text-[13px] font-medium inline-flex items-center gap-1.5", mode === k ? "bg-surface shadow-card text-ink" : "text-muted")}>
                    <Icon size={15} />{l}
                  </button>
                ))}
              </div>
              {mode === "write" && (
                <Button variant="brand" disabled={padEmpty || reading} onClick={read}>
                  <Sparkles size={16} />{reading ? "Reading your writing…" : "Read handwriting"}
                </Button>
              )}
            </div>
            <div className={cx("px-5 pb-5", mode !== "write" && "hidden")}>
              {!ai && <p className="text-[13px] rounded-lg bg-amber-soft text-amber px-3 py-2 mb-3">The handwriting reader isn't connected on this server yet. You can still write; the page is saved with the visit, and you type the notes.</p>}
              <InkPad ref={pad} onChange={setPadEmpty} />
            </div>

            {mode === "type" && (
              <div className="px-5 pb-5 flex flex-col gap-4">
                {readNote && <p className="text-[13px] rounded-lg bg-amber-soft text-amber px-3 py-2">{readNote}</p>}
                {unsure.length > 0 && (
                  <div className="rounded-lg bg-amber-soft px-3 py-2.5 text-[13px] text-amber flex flex-wrap items-center gap-1.5">
                    <span className="font-medium mr-1">Check these, the reader wasn't sure:</span>
                    {unsure.map((u) => <span key={u} className="bg-white/70 rounded px-1.5 font-medium">{u}</span>)}
                    <button onClick={() => setUnsure([])} className="ml-auto underline underline-offset-2">Looks right</button>
                  </div>
                )}
                <div className="grid md:grid-cols-2 gap-4">
                  <Field label="Complaint"><textarea className="input" rows={2} value={f.complaint} onChange={(e) => set("complaint", e.target.value)} /></Field>
                  <Field label="Findings / diagnosis"><textarea className="input" rows={2} value={f.findings} onChange={(e) => set("findings", e.target.value)} /></Field>
                </div>
                <Field label="Treatment done today"><textarea className="input" rows={2} value={f.treatment} onChange={(e) => set("treatment", e.target.value)} /></Field>
              </div>
            )}
          </Card>

          {/* Prescription */}
          <Card>
            <CardHeader title="Prescription" sub={f.rx.length ? undefined : "No medicines yet. Tap a common one or add your own."} />
            <div className="px-5 pb-5">
              {f.rx.length > 0 && (
                <div className="flex flex-col gap-2 mb-3">
                  {f.rx.map((r, i) => {
                    const bad = warn.find((w) => w.drug === r.drug);
                    return (
                      <div key={i} className={cx("grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,2.2fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_auto] gap-2 items-center rounded-xl p-2", bad ? "bg-red-soft ring-1 ring-red/30" : "bg-sunken/70")}>
                        <input className="input bg-surface col-span-1" list="meds" value={r.drug} placeholder="Medicine" onChange={(e) => {
                          const m = meds.find((x) => x.name === e.target.value);
                          setRx(i, m ? { drug: m.name, dose: r.dose || m.dose, days: r.days || m.days } : { drug: e.target.value });
                        }} />
                        <button onClick={() => set("rx", f.rx.filter((_, j) => j !== i))} aria-label="Remove" className="sm:order-last h-10 w-10 grid place-items-center rounded-lg text-muted hover:text-red hover:bg-surface"><Trash2 size={16} /></button>
                        <input className="input bg-surface" value={r.dose} placeholder="1-0-1 after food" onChange={(e) => setRx(i, { dose: e.target.value })} />
                        <input className="input bg-surface" value={r.days} placeholder="5 days" onChange={(e) => setRx(i, { days: e.target.value })} />
                        {bad && <p className="col-span-full flex items-center gap-1.5 text-[13px] text-red font-medium px-1"><AlertTriangle size={15} />Check: {bad.why}.</p>}
                      </div>
                    );
                  })}
                </div>
              )}
              <datalist id="meds">{meds.map((m) => <option key={m.name} value={m.name} />)}</datalist>
              <div className="flex flex-wrap gap-1.5">
                {meds.slice(0, 9).map((m) => (
                  <button key={m.name} onClick={() => addMed(m)} className="h-8 px-2.5 rounded-lg border border-line-strong text-[12.5px] text-ink-2 hover:bg-sunken">
                    + {m.name.replace(/^(Tab|Cap)\.\s*/, "")}
                  </button>
                ))}
                <button onClick={() => addMed()} className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-brand hover:bg-brand-soft inline-flex items-center gap-1"><Plus size={14} />Other</button>
              </div>
              <div className="grid md:grid-cols-2 gap-4 mt-5">
                <Field label="Advice"><input className="input" value={f.advice} onChange={(e) => set("advice", e.target.value)} placeholder="e.g. Warm salt water rinses, soft food for 2 days" /></Field>
                <div>
                  <Field label="Next visit"><input className="input" value={f.nextVisit} onChange={(e) => set("nextVisit", e.target.value)} placeholder="e.g. Obturation in 1 week" /></Field>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {NEXT.map((n) => <button key={n} onClick={() => set("nextVisit", f.nextVisit && !NEXT.some((x) => f.nextVisit.endsWith(x)) ? `${f.nextVisit} in ${n}` : n)} className="h-7 px-2.5 rounded-md bg-sunken text-[12px] text-ink-2 hover:bg-line">{n}</button>)}
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* Work done & charges */}
          <Card>
            <CardHeader title="Work done today" sub="This is what reception bills." action={total > 0 ? <span className="text-[15px] font-semibold tnum">{inr(total)}</span> : undefined} />
            <div className="px-5 pb-5">
              <datalist id="procs">{procs.map((p) => <option key={p.name} value={p.name} />)}</datalist>
              {f.work.map((w, i) => (
                <div key={i} className="grid grid-cols-[72px_minmax(0,1fr)_110px_40px] gap-2 mb-2">
                  <input className="input tnum" value={w.tooth ?? ""} placeholder="Tooth" onChange={(e) => setWork(i, { tooth: e.target.value })} />
                  <input className="input" list="procs" value={w.procedure} placeholder="Procedure" onChange={(e) => {
                    const p = procs.find((x) => x.name === e.target.value);
                    setWork(i, p ? { procedure: p.name, fee: p.fee } : { procedure: e.target.value });
                  }} />
                  <input className="input tnum text-right" inputMode="numeric" value={w.fee || ""} placeholder="₹" onChange={(e) => setWork(i, { fee: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
                  <button onClick={() => set("work", f.work.filter((_, j) => j !== i))} aria-label="Remove" className="h-10 w-10 grid place-items-center rounded-lg text-muted hover:text-red hover:bg-sunken"><Trash2 size={16} /></button>
                </div>
              ))}
              <div className="flex flex-wrap gap-1.5">
                {procs.slice(0, 8).map((p) => (
                  <button key={p.name} onClick={() => set("work", [...f.work, { procedure: p.name, fee: p.fee, tooth: "" }])} className="h-8 px-2.5 rounded-lg border border-line-strong text-[12.5px] text-ink-2 hover:bg-sunken">+ {p.name}</button>
                ))}
                <button onClick={() => set("work", [...f.work, { procedure: "", fee: 0, tooth: "" }])} className="h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-brand hover:bg-brand-soft inline-flex items-center gap-1"><Plus size={14} />Other</button>
              </div>
            </div>
          </Card>
        </div>

        {/* Side: images, lab, history */}
        <div className="flex flex-col gap-5">
          <Images patientId={patient.id} visitId={visit.id} images={images} />
          <Card>
            <CardHeader title="Lab work" action={<Button size="sm" onClick={() => setLabOpen(true)}><FlaskConical size={15} />Send to lab</Button>} />
          </Card>
          <Card>
            <CardHeader title="Earlier visits" />
            <div className="px-5 pb-4 flex flex-col gap-3">
              {history.length === 0 ? <p className="text-[13px] text-muted">First visit.</p> : history.map((h) => (
                <div key={h.id} className="text-[13px]">
                  <p className="text-xs text-muted">{h.when}</p>
                  <p className="text-ink-2">{h.treatment || h.findings}</p>
                  {h.nextVisit && <p className="text-muted">Next: {h.nextVisit}</p>}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Sticky action bar */}
      <div className="fixed bottom-[calc(60px+env(safe-area-inset-bottom))] lg:bottom-0 left-0 lg:left-[232px] right-0 z-10 bg-surface/95 backdrop-blur border-t border-line">
        <div className="mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-8 h-16 flex items-center gap-3">
          <p className="text-[13px] text-muted flex-1 truncate hidden sm:block">
            {warn.length ? <span className="text-red font-medium">Fix the medicine warning before signing</span> : filled ? "Check the notes, then sign. The prescription goes to the patient on WhatsApp." : "Write or type the notes for this visit."}
          </p>
          <Button disabled={pending} onClick={() => run(() => saveVisit(visit.id, f))}>Save draft</Button>
          <Button variant="primary" disabled={pending || !filled || warn.length > 0 || mode === "write" && !filled}
            onClick={() => run(() => signVisit(visit.id, f), () => router.refresh())}>
            <Check size={16} />Sign and send
          </Button>
        </div>
      </div>
      {labOpen && <LabDialog patientId={patient.id} visitId={visit.id} defaultWork={f.work.find((w) => /crown|denture|bridge|aligner/i.test(w.procedure))} onClose={() => setLabOpen(false)} />}
    </div>
  );
}

function SignedView({ visit, patient, f }: { visit: Props["visit"]; patient: Props["patient"]; f: VisitFields }) {
  return (
    <div className="max-w-[720px] mx-auto">
      <Card className="p-6 text-center fade-up">
        <span className="mx-auto h-12 w-12 rounded-full bg-green-soft text-green grid place-items-center"><Check size={24} strokeWidth={2.5} /></span>
        <h1 className="text-[19px] font-semibold mt-3">Done with {patient.name}</h1>
        <p className="text-[13.5px] text-muted mt-1">The prescription was sent on WhatsApp. Reception will see the charges in Billing.</p>
        <div className="flex flex-wrap justify-center gap-2 mt-5">
          <a href={`/d/${visit.docToken}/prescription.pdf`} target="_blank" rel="noreferrer" className="inline-flex"><Button><FileText size={16} />Prescription (print)</Button></a>
          <LinkButton href="/queue" variant="primary">Next patient</LinkButton>
        </div>
      </Card>
      <Card className="mt-5 p-5 text-[13.5px] grid gap-2">
        <p><span className="text-muted">Findings:</span> {f.findings}</p>
        <p><span className="text-muted">Treatment:</span> {f.treatment}</p>
        {f.rx.length > 0 && <p><span className="text-muted">Medicines:</span> {f.rx.map((r) => `${r.drug} ${r.dose} × ${r.days}`).join("; ")}</p>}
        {f.nextVisit && <p><span className="text-muted">Next visit:</span> {f.nextVisit}</p>}
      </Card>
    </div>
  );
}

function Images({ patientId, visitId, images }: { patientId: number; visitId: number; images: { id: number; label: string; when: string }[] }) {
  const { run, pending } = useAction();
  const file = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<number | null>(null);
  const onFile = async (fl: File) => {
    const url = await shrink(fl);
    run(() => addImage(patientId, visitId, url, fl.name.match(/\.(jpe?g|png|webp|heic)$/i) ? "Photo" : "Image"));
  };
  return (
    <Card>
      <CardHeader title="X-rays & photos" action={
        <Button size="sm" disabled={pending} onClick={() => file.current?.click()}><Camera size={15} />Take photo</Button>
      } />
      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const fl = e.target.files?.[0]; if (fl) onFile(fl); e.target.value = ""; }} />
      <div className="px-5 pb-4">
        {images.length === 0 ? (
          <p className="text-[13px] text-muted flex gap-2"><Monitor size={16} className="shrink-0 mt-0.5" />X-rays from the sensor PC appear here by themselves once the X-ray bridge is installed there.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {images.map((i) => (
              <button key={i.id} onClick={() => setView(i.id)} className="aspect-square rounded-lg overflow-hidden bg-ink/90">
                <img src={`/img/${i.id}`} alt={i.label} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
      {view != null && (
        <Dialog open onClose={() => setView(null)} title={images.find((i) => i.id === view)?.label ?? "Image"} wide>
          <img src={`/img/${view}`} alt="" className="w-full rounded-lg bg-black" />
          <p className="text-xs text-muted mt-2">{images.find((i) => i.id === view)?.when}</p>
        </Dialog>
      )}
    </Card>
  );
}

/** Phone camera photos are large; keep them around 1600px on the long side. */
async function shrink(f: File): Promise<string> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

function LabDialog({ patientId, visitId, defaultWork, onClose }: { patientId: number; visitId: number; defaultWork?: WorkItem; onClose: () => void }) {
  const { run, pending } = useAction();
  const inWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const [f, setF] = useState({ work: defaultWork?.procedure ?? "", teeth: defaultWork?.tooth ?? "", shade: "", lab: "Precision Dental Lab", dueOn: inWeek });
  return (
    <Dialog open onClose={onClose} title="Send to lab" footer={<Button variant="primary" disabled={pending} onClick={() => run(() => sendToLab(patientId, visitId, f), onClose)}>Add to lab work</Button>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Work" className="col-span-2"><input className="input" value={f.work} onChange={(e) => setF({ ...f, work: e.target.value })} placeholder="e.g. Zirconia crown" /></Field>
        <Field label="Teeth"><input className="input" value={f.teeth} onChange={(e) => setF({ ...f, teeth: e.target.value })} placeholder="36" /></Field>
        <Field label="Shade"><input className="input" value={f.shade} onChange={(e) => setF({ ...f, shade: e.target.value })} placeholder="A2" /></Field>
        <Field label="Lab"><input className="input" value={f.lab} onChange={(e) => setF({ ...f, lab: e.target.value })} /></Field>
        <Field label="Due back"><input type="date" className="input" value={f.dueOn} onChange={(e) => setF({ ...f, dueOn: e.target.value })} /></Field>
      </div>
      <p className="text-xs text-muted mt-3"><Badge>Tip</Badge> Reception tracks this in Lab work and marks it received when it comes back.</p>
    </Dialog>
  );
}

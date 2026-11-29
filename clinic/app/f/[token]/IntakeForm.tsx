"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button, Field, cx } from "@/components/ui";
import { submitIntake, type Intake } from "./actions";

const CONDITIONS = ["Diabetes", "High BP", "Heart problem", "Asthma", "Thyroid", "Pregnant", "Blood thinners", "Allergic to a medicine"];
const HEARD = ["Friend or family", "Google", "Passing by", "Doctor referred", "Instagram"];

export function IntakeForm({ token, desk, initial, clinic }: { token: string; desk: boolean; clinic: string; initial: { name: string; age: string; sex: string; guardian: string; area: string } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [f, setF] = useState<Intake>({ ...initial, complaint: "", conditions: [], allergyDetail: "", medicines: "", referredBy: "", consent: false });
  const set = <K extends keyof Intake>(k: K, v: Intake[K]) => setF((x) => ({ ...x, [k]: v }));
  const toggle = (c: string) => set("conditions", f.conditions.includes(c) ? f.conditions.filter((x) => x !== c) : [...f.conditions, c]);
  const child = f.age !== "" && Number(f.age) < 15;

  const submit = () => start(async () => {
    setError("");
    const r = await submitIntake(token, f, desk);
    if (!r.ok) { setError(r.error || "Please check the form"); return; }
    if (desk) router.push("/requests");
    else setSent(true);
  });

  if (sent) return (
    <div className="text-center py-10 fade-up">
      <span className="mx-auto h-12 w-12 rounded-full bg-green-soft text-green grid place-items-center"><Check size={24} strokeWidth={2.5} /></span>
      <p className="text-[17px] font-semibold mt-4">Thank you, we have your details</p>
      <p className="text-[14px] text-muted mt-1">Reception will confirm your time on WhatsApp shortly. You can close this page.</p>
    </div>
  );

  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Field label="Patient's full name"><input className="input h-11 text-[15px]" value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Age (years)"><input className="input h-11 text-[15px] tnum" inputMode="numeric" value={f.age} onChange={(e) => set("age", e.target.value.replace(/\D/g, "").slice(0, 3))} /></Field>
        <Field label="Gender">
          <div className="grid grid-cols-3 gap-1.5">
            {[["M", "Male"], ["F", "Female"], ["O", "Other"]].map(([v, l]) => (
              <button key={v} type="button" onClick={() => set("sex", v)} className={cx("h-11 rounded-lg border text-[14px]", f.sex === v ? "bg-brand text-white border-brand" : "border-line-strong")}>{l}</button>
            ))}
          </div>
        </Field>
      </div>
      {child && <Field label="Parent or guardian's name"><input className="input h-11 text-[15px]" value={f.guardian} onChange={(e) => set("guardian", e.target.value)} placeholder="e.g. Divya (mother)" /></Field>}
      <Field label="Area you live in"><input className="input h-11 text-[15px]" value={f.area} onChange={(e) => set("area", e.target.value)} placeholder="e.g. Velachery" /></Field>
      <Field label="What's the problem?"><textarea className="input text-[15px]" rows={2} value={f.complaint} onChange={(e) => set("complaint", e.target.value)} placeholder="e.g. Pain in a lower back tooth for 3 days" /></Field>

      <div>
        <p className="text-[13px] font-medium text-ink-2">Do you have any of these?</p>
        <p className="text-xs text-muted mb-2">Tap all that apply. This keeps your treatment safe.</p>
        <div className="flex flex-wrap gap-2">
          {CONDITIONS.map((c) => {
            const on = f.conditions.includes(c);
            return (
              <button key={c} type="button" onClick={() => toggle(c)} aria-pressed={on}
                className={cx("h-10 px-3.5 rounded-full border text-[14px] inline-flex items-center gap-1.5", on ? "bg-brand text-white border-brand" : "border-line-strong text-ink-2")}>
                {on && <Check size={14} strokeWidth={2.6} />}{c}
              </button>
            );
          })}
        </div>
        {f.conditions.includes("Allergic to a medicine") && (
          <input className="input h-11 text-[15px] mt-3" value={f.allergyDetail} onChange={(e) => set("allergyDetail", e.target.value)} placeholder="Which medicine? e.g. Penicillin" />
        )}
      </div>

      <Field label="Medicines you take regularly"><input className="input h-11 text-[15px]" value={f.medicines} onChange={(e) => set("medicines", e.target.value)} placeholder="None" /></Field>

      <div>
        <p className="text-[13px] font-medium text-ink-2 mb-2">How did you hear about us? <span className="text-muted font-normal">(optional)</span></p>
        <div className="flex flex-wrap gap-2">
          {HEARD.map((h) => (
            <button key={h} type="button" onClick={() => set("referredBy", f.referredBy === h ? "" : h)}
              className={cx("h-9 px-3 rounded-full border text-[13.5px]", f.referredBy === h ? "bg-ink text-white border-ink" : "border-line-strong text-ink-2")}>{h}</button>
          ))}
        </div>
      </div>

      <label className="flex items-start gap-3 rounded-xl bg-sunken px-4 py-3.5 cursor-pointer">
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#0f6e66]" checked={f.consent} onChange={(e) => set("consent", e.target.checked)} />
        <span className="text-[13.5px] text-ink-2">I agree that {clinic} keeps these details and my treatment records, and contacts me on WhatsApp about my visits.</span>
      </label>

      {error && <p className="text-[14px] text-red" role="alert">{error}</p>}
      <Button variant="brand" size="lg" disabled={pending} className="w-full">{pending ? "Sending…" : desk ? "Save details" : "Send details"}</Button>
    </form>
  );
}

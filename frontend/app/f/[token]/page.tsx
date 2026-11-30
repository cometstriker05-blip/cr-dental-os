"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CalendarCheck2, Check, CheckCircle2, Loader2, MapPin, Phone, Stethoscope } from "lucide-react";
import { api } from "@/lib/api";
import { LogoMark } from "@/components/Logo";

const CONDITIONS = ["Diabetes", "High BP", "Heart problem", "Asthma", "Thyroid", "Blood thinners", "Bleeding problem", "Epilepsy"];

function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`h-10 px-3.5 rounded-full border text-[15px] inline-flex items-center gap-1.5 transition-colors ${
        on ? "bg-teal-700 border-teal-700 text-white" : "bg-white border-zinc-300 text-zinc-800 active:bg-zinc-100"}`}>
      {on && <Check size={15} strokeWidth={2.6} />}{children}
    </button>
  );
}

/**
 * The patient's booking form, opened from the WhatsApp message. No sign-in, no
 * app chrome: one short page that works on any phone.
 */
export default function PatientForm() {
  const { token } = useParams<{ token: string }>();
  const [clinicSlug, setClinicSlug] = useState<string | null>(null);
  const [desk, setDesk] = useState(false);
  const [info, setInfo] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    name: "", age: "", gender: "", area: "", reason: "", conditions: [] as string[],
    allergic: "" as "" | "yes" | "no", allergies: "", medicines: "", pregnant: false, consent: false,
  });

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const slug = q.get("c");
    setClinicSlug(slug);
    setDesk(q.get("desk") === "1");
    api.publicForm(token, slug).then((d) => {
      setInfo(d);
      const p = d.patient;
      setF((x) => ({
        ...x, name: p.name || "", age: p.age != null ? String(p.age) : "", gender: p.gender || "", area: p.area || "",
        reason: p.reason || "", conditions: (p.conditions || "").split(",").map((s: string) => s.trim()).filter((s: string) => CONDITIONS.includes(s)),
        allergic: p.allergies ? "yes" : "", allergies: p.allergies || "", medicines: p.medicines || "",
      }));
      if (d.submitted) setDone(true);
    }).catch((e) => setError(e.message));
  }, [token]);

  const toggle = (c: string) => setF((x) => ({ ...x, conditions: x.conditions.includes(c) ? x.conditions.filter((y) => y !== c) : [...x.conditions, c] }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.consent) return setError("Please tick the box at the end to continue.");
    if (!f.allergic) return setError("Please tell us if you are allergic to any medicine.");
    setBusy(true);
    setError(null);
    try {
      await api.submitPublicForm(token, clinicSlug, {
        name: f.name, age: f.age ? Number(f.age) : null, gender: f.gender || null, area: f.area, reason: f.reason,
        conditions: f.conditions, allergies: f.allergic === "yes" ? f.allergies || "Yes, not sure which" : "",
        medicines: f.medicines, pregnant: f.pregnant, consent: true, desk,
      });
      setDone(true);
      window.scrollTo(0, 0);
    } catch (err: any) { setError(err.message); }
    setBusy(false);
  }

  const input = "w-full h-12 rounded-xl border border-zinc-300 bg-white px-4 text-[16px] text-zinc-900 outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-600/10";
  const label = "block text-[15px] font-medium text-zinc-900 mb-2";

  return (
    <div className="min-h-screen bg-[#f4f3ef] text-zinc-900">
      <div className="max-w-md mx-auto px-4 pt-6 pb-16">
        <div className="flex items-center gap-2.5 mb-5">
          <LogoMark size={30} />
          <div>
            <p className="font-semibold leading-tight">{info?.clinic?.name || " "}</p>
            {info?.clinic?.address && <p className="text-xs text-zinc-500 flex items-center gap-1"><MapPin size={11} /> {info.clinic.address}</p>}
          </div>
        </div>

        {desk && <p className="mb-4 rounded-xl bg-violet-100 text-violet-900 px-4 py-2.5 text-sm">Filling in for the patient at the desk.</p>}

        {!info && !error && <div className="py-24 flex justify-center"><Loader2 className="animate-spin text-zinc-400" /></div>}
        {!info && error && <p className="rounded-2xl bg-white p-6 text-center text-zinc-700">{error}</p>}

        {info && done && (
          <div className="rounded-2xl bg-white p-6 text-center shadow-sm">
            <span className="mx-auto w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center"><CheckCircle2 size={34} /></span>
            <h1 className="mt-4 text-xl font-semibold">Thank you{f.name ? `, ${f.name.split(" ")[0]}` : ""}!</h1>
            <p className="mt-2 text-zinc-600">The clinic will confirm your appointment on WhatsApp shortly.</p>
            <div className="mt-5 rounded-xl bg-zinc-50 px-4 py-3 text-left text-sm">
              <p className="flex items-center gap-2"><CalendarCheck2 size={16} className="text-teal-700" /> {info.when}</p>
              {info.doctor && <p className="flex items-center gap-2 mt-1.5"><Stethoscope size={16} className="text-teal-700" /> {info.doctor}</p>}
              {info.clinic.phone && <a href={`tel:${info.clinic.phone}`} className="flex items-center gap-2 mt-1.5 text-teal-700"><Phone size={16} /> {info.clinic.phone}</a>}
            </div>
            {desk && <button onClick={() => window.close()} className="mt-5 h-11 px-5 rounded-xl bg-zinc-900 text-white">Close</button>}
          </div>
        )}

        {info && !done && info.cancelled && (
          <p className="rounded-2xl bg-white p-6 text-center text-zinc-700">This booking was cancelled. Please call {info.clinic.phone || "the clinic"} to book again.</p>
        )}

        {info && !done && !info.cancelled && (
          <form onSubmit={submit} className="space-y-4">
            <div className="rounded-2xl bg-teal-800 text-white p-5">
              <p className="text-sm text-teal-100">Your visit</p>
              <p className="text-lg font-semibold mt-0.5">{info.when}</p>
              {info.doctor && <p className="text-sm text-teal-100 mt-0.5">with {info.doctor}</p>}
            </div>

            <div className="rounded-2xl bg-white p-5 space-y-5 shadow-sm">
              <div><label className={label} htmlFor="n">Full name</label><input id="n" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={input} /></div>
              <div className="grid grid-cols-[1fr_2fr] gap-3">
                <div><label className={label} htmlFor="a">Age</label><input id="a" inputMode="numeric" value={f.age} onChange={(e) => setF({ ...f, age: e.target.value.replace(/\D/g, "").slice(0, 3) })} className={input} /></div>
                <div>
                  <span className={label}>Gender</span>
                  <div className="flex gap-2">
                    {[["male", "Male"], ["female", "Female"], ["other", "Other"]].map(([v, l]) => (
                      <Chip key={v} on={f.gender === v} onClick={() => setF({ ...f, gender: v, pregnant: v === "female" ? f.pregnant : false })}>{l}</Chip>
                    ))}
                  </div>
                </div>
              </div>
              <div><label className={label} htmlFor="ar">Area you live in</label><input id="ar" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="e.g. Velachery" className={input} /></div>
              <div><label className={label} htmlFor="r">What is the problem?</label>
                <textarea id="r" rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. pain in lower left tooth for 3 days"
                  className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-[16px] outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-600/10" />
              </div>
            </div>

            <div className="rounded-2xl bg-white p-5 space-y-5 shadow-sm">
              <div>
                <span className={label}>Do you have any of these?</span>
                <div className="flex flex-wrap gap-2">
                  {CONDITIONS.map((c) => <Chip key={c} on={f.conditions.includes(c)} onClick={() => toggle(c)}>{c}</Chip>)}
                  {f.gender === "female" && <Chip on={f.pregnant} onClick={() => setF({ ...f, pregnant: !f.pregnant })}>Pregnant</Chip>}
                </div>
              </div>
              <div>
                <span className={label}>Allergic to any medicine?</span>
                <div className="flex gap-2">
                  <Chip on={f.allergic === "no"} onClick={() => setF({ ...f, allergic: "no", allergies: "" })}>No</Chip>
                  <Chip on={f.allergic === "yes"} onClick={() => setF({ ...f, allergic: "yes" })}>Yes</Chip>
                </div>
                {f.allergic === "yes" && <input autoFocus value={f.allergies} onChange={(e) => setF({ ...f, allergies: e.target.value })} placeholder="Which medicine? e.g. Penicillin" className={`${input} mt-3`} />}
              </div>
              <div><label className={label} htmlFor="m">Medicines you take daily (if any)</label><input id="m" value={f.medicines} onChange={(e) => setF({ ...f, medicines: e.target.value })} placeholder="e.g. Metformin 500" className={input} /></div>
            </div>

            <label className="flex items-start gap-3 rounded-2xl bg-white p-5 shadow-sm cursor-pointer">
              <input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} className="mt-1 w-5 h-5 accent-teal-700" />
              <span className="text-[14px] text-zinc-700">I agree that {info.clinic.name} may keep these details for my treatment and contact me on WhatsApp about my visits.</span>
            </label>

            {error && <p className="rounded-xl bg-rose-50 text-rose-700 px-4 py-3 text-sm">{error}</p>}
            <button type="submit" disabled={busy} className="w-full h-14 rounded-2xl bg-teal-700 text-white text-[17px] font-semibold active:bg-teal-800 disabled:opacity-60 inline-flex items-center justify-center gap-2">
              {busy && <Loader2 size={18} className="animate-spin" />} Send to the clinic
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

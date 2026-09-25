"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ageFrom } from "@/lib/format";

export const CHIEF_COMPLAINTS = [
  "Implant Consultation", "Crown / Bridge", "Dentures", "Full Mouth Rehab",
  "Veneers / Smile Design", "Tooth Pain", "Broken Tooth", "Check-up / Cleaning",
];
const GENDERS = ["Male", "Female", "Other"];
// Conditions that change how a dentist treats someone — one tap to record.
const MEDICAL_FLAGS = [
  "Diabetes", "Hypertension", "Heart disease", "Blood thinners", "Asthma",
  "Thyroid", "Pregnant", "Epilepsy", "Hepatitis", "Kidney disease",
];
const COMMON_ALLERGIES = ["Penicillin", "Sulfa drugs", "Aspirin / NSAIDs", "Local anaesthetic", "Latex"];
const LANGUAGES = [["en", "English"], ["ta", "Tamil"], ["hi", "Hindi"], ["te", "Telugu"], ["ml", "Malayalam"], ["kn", "Kannada"]];

const FIELDS = [
  "full_name", "phone", "email", "date_of_birth", "gender", "address", "chief_complaint",
  "allergies", "medical_history", "current_medications", "dental_history",
  "insurance_provider", "insurance_policy_number", "language_preference", "branch_id",
] as const;
type Form = Record<(typeof FIELDS)[number], string>;

function toForm(p?: any): Form {
  const f = {} as Form;
  FIELDS.forEach((k) => { f[k] = (p?.[k] ?? "") as string; });
  if (!f.language_preference) f.language_preference = "en";
  return f;
}

function toggleInList(text: string, item: string) {
  const parts = text.split(",").map((s) => s.trim()).filter(Boolean);
  const has = parts.some((p) => p.toLowerCase() === item.toLowerCase());
  return (has ? parts.filter((p) => p.toLowerCase() !== item.toLowerCase()) : [...parts, item]).join(", ");
}

function listHas(text: string, item: string) {
  return text.split(",").some((s) => s.trim().toLowerCase() === item.toLowerCase());
}

const input = "w-full border rounded-md px-3 h-9 text-sm bg-surface text-ink";

/** Registration (no `patient`) and full edit (with `patient`). */
export default function PatientForm({
  patient,
  onSaved,
}: {
  patient?: any;
  onSaved: (p: any) => void;
}) {
  const editing = !!patient;
  const [form, setForm] = useState<Form>(() => toForm(patient));
  const [showMore, setShowMore] = useState(editing);
  const [duplicates, setDuplicates] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<any[]>([]);

  const set = (k: keyof Form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  // Clinics with more than one location file each patient under a branch;
  // new patients default to the main clinic.
  useEffect(() => {
    api.listBranches().then((rows) => {
      const active = rows.filter((b: any) => b.is_active);
      setBranches(active);
      if (!patient && active.length) {
        const main = active.find((b: any) => b.is_headquarters) || active[0];
        setForm((f) => (f.branch_id ? f : { ...f, branch_id: main.id }));
      }
    }).catch(() => setBranches([]));
  }, [patient]);

  // Warn (don't block — families often share one number) when the phone is already on file.
  useEffect(() => {
    const digits = form.phone.replace(/\D/g, "");
    if (digits.length < 10) { setDuplicates([]); return; }
    const t = setTimeout(() => {
      api.listPatients(digits.slice(-10))
        .then((rows) => setDuplicates(rows.filter((r: any) => r.id !== patient?.id).slice(0, 3)))
        .catch(() => setDuplicates([]));
    }, 300);
    return () => clearTimeout(t);
  }, [form.phone, patient?.id]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const payload: Record<string, string | null> = {};
    FIELDS.forEach((k) => {
      const v = form[k].trim();
      if (editing) payload[k] = v || null;       // clearing a field should clear it
      else if (v) payload[k] = v;                // don't send "" as a date, etc.
    });
    if (editing) {
      payload.full_name = form.full_name.trim();
      payload.phone = form.phone.trim();
    }
    setSaving(true);
    try {
      onSaved(editing ? await api.updatePatient(patient.id, payload) : await api.createPatient(payload));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const age = ageFrom(form.date_of_birth);

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <Label htmlFor="pf-name">Full name <span className="text-danger">*</span></Label>
          <input id="pf-name" required autoFocus={!editing} value={form.full_name} onChange={(e) => set("full_name", e.target.value)} className={input} />
        </div>
        <div>
          <Label htmlFor="pf-phone">Mobile <span className="text-danger">*</span></Label>
          <input id="pf-phone" required type="tel" inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} className={input} />
        </div>
        <div>
          <Label htmlFor="pf-gender">Gender</Label>
          <select id="pf-gender" value={form.gender} onChange={(e) => set("gender", e.target.value)} className={input}>
            <option value="">Select…</option>
            {GENDERS.map((g) => <option key={g}>{g}</option>)}
          </select>
        </div>
        {branches.length > 1 && (
          <div>
            <Label htmlFor="pf-branch">Branch</Label>
            <select id="pf-branch" value={form.branch_id} onChange={(e) => set("branch_id", e.target.value)} className={input}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        )}
        {duplicates.length > 0 && (
          <div className="sm:col-span-2 text-xs bg-warning/10 border border-warning/20 rounded-md px-3 py-2 text-ink">
            This number is already on file for{" "}
            {duplicates.map((d, i) => (
              <span key={d.id}>
                {i > 0 && ", "}
                <Link href={`/patients/${d.id}`} className="underline font-medium" target="_blank">{d.full_name}</Link>
              </span>
            ))}
            . Continue only if this is a different person (e.g. a family member).
          </div>
        )}
        <div>
          <Label htmlFor="pf-dob">Date of birth {age != null && <span className="text-muted">· {age} yrs</span>}</Label>
          <input id="pf-dob" type="date" max={new Date().toISOString().slice(0, 10)} value={form.date_of_birth}
            onChange={(e) => set("date_of_birth", e.target.value)} className={input} />
        </div>
        <div>
          <Label htmlFor="pf-address">Area / City</Label>
          <input id="pf-address" placeholder="e.g. Valasaravakkam" value={form.address} onChange={(e) => set("address", e.target.value)} className={input} />
        </div>
      </div>

      <div>
        <Label>Reason for visit</Label>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {CHIEF_COMPLAINTS.map((c) => (
            <button key={c} type="button" aria-pressed={form.chief_complaint === c}
              onClick={() => set("chief_complaint", form.chief_complaint === c ? "" : c)}
              className={`h-7 px-2.5 rounded-md border text-[13px] ${form.chief_complaint === c ? "border-clinical/50 bg-clinical/[0.08] text-clinical font-medium" : "border-line bg-surface text-muted hover:border-lineStrong hover:text-ink"}`}>
              {c}
            </button>
          ))}
        </div>
        <input aria-label="Reason for visit" placeholder="Or type another reason…" value={form.chief_complaint}
          onChange={(e) => set("chief_complaint", e.target.value)} className={input} />
      </div>

      {/* Safety-critical history: asked at registration, not buried. */}
      <div className="border border-line bg-paper/60 rounded-lg p-4 space-y-3">
        <p className="text-sm font-medium text-ink">Medical alerts</p>
        <div>
          <Label>Allergies</Label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {COMMON_ALLERGIES.map((a) => (
              <button key={a} type="button" aria-pressed={listHas(form.allergies, a)}
                onClick={() => set("allergies", toggleInList(form.allergies, a))}
                className={`h-7 px-2.5 rounded-md border text-[13px] ${listHas(form.allergies, a) ? "border-danger/40 bg-danger/[0.08] text-danger font-medium" : "border-line bg-surface text-muted hover:border-lineStrong hover:text-ink"}`}>
                {a}
              </button>
            ))}
          </div>
          <input aria-label="Allergies" placeholder="None known" value={form.allergies} onChange={(e) => set("allergies", e.target.value)} className={input} />
        </div>
        <div>
          <Label>Medical conditions</Label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {MEDICAL_FLAGS.map((m) => (
              <button key={m} type="button" aria-pressed={listHas(form.medical_history, m)}
                onClick={() => set("medical_history", toggleInList(form.medical_history, m))}
                className={`h-7 px-2.5 rounded-md border text-[13px] ${listHas(form.medical_history, m) ? "border-warning/40 bg-warning/[0.1] text-warning font-medium" : "border-line bg-surface text-muted hover:border-lineStrong hover:text-ink"}`}>
                {m}
              </button>
            ))}
          </div>
          <input aria-label="Medical history" placeholder="Other conditions, surgeries…" value={form.medical_history}
            onChange={(e) => set("medical_history", e.target.value)} className={input} />
        </div>
        <div>
          <Label htmlFor="pf-meds">Current medications</Label>
          <input id="pf-meds" placeholder="e.g. Metformin 500mg, Ecosprin 75mg" value={form.current_medications}
            onChange={(e) => set("current_medications", e.target.value)} className={input} />
        </div>
      </div>

      {!showMore ? (
        <button type="button" onClick={() => setShowMore(true)} className="text-[13px] font-medium text-clinical hover:underline">
          Add email, dental history, insurance or language
        </button>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="pf-email">Email</Label>
            <input id="pf-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} className={input} />
          </div>
          <div>
            <Label htmlFor="pf-lang">Preferred language</Label>
            <select id="pf-lang" value={form.language_preference} onChange={(e) => set("language_preference", e.target.value)} className={input}>
              {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="pf-dental">Past dental history</Label>
            <input id="pf-dental" placeholder="e.g. RCT on 46 (2022), wears partial denture" value={form.dental_history}
              onChange={(e) => set("dental_history", e.target.value)} className={input} />
          </div>
          <div>
            <Label htmlFor="pf-ins">Insurance provider</Label>
            <input id="pf-ins" value={form.insurance_provider} onChange={(e) => set("insurance_provider", e.target.value)} className={input} />
          </div>
          <div>
            <Label htmlFor="pf-pol">Policy number</Label>
            <input id="pf-pol" value={form.insurance_policy_number} onChange={(e) => set("insurance_policy_number", e.target.value)} className={input} />
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" className="w-full" disabled={saving || !form.full_name.trim() || !form.phone.trim()}>
        {saving ? "Saving…" : editing ? "Save changes" : "Register patient"}
      </Button>
    </form>
  );
}

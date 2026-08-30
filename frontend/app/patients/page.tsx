"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";

const CHIEF_COMPLAINTS = [
  "Implant Consultation",
  "Crown / Bridge",
  "Dentures",
  "Full Mouth Rehab",
  "Veneers / Smile Design",
  "Tooth Pain",
  "Broken Tooth",
  "Check-up / Cleaning",
];

const GENDERS = ["Male", "Female", "Other"];

const EMPTY_FORM = {
  full_name: "",
  phone: "",
  date_of_birth: "",
  gender: "",
  address: "",
  chief_complaint: "",
};

function ageFromDob(dob: string): string {
  if (!dob) return "";
  const d = new Date(dob);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? `${age} yrs` : "";
}

export default function PatientsPage() {
  const [patients, setPatients] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  async function load() {
    try {
      const data = await api.listPatients(search || undefined);
      setPatients(data);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [search]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    // Drop empty optional fields so the API doesn't try to parse "" as a date, etc.
    const payload: Record<string, string> = { full_name: form.full_name, phone: form.phone };
    (["date_of_birth", "gender", "address", "chief_complaint"] as const).forEach((k) => {
      if (form[k]) payload[k] = form[k];
    });
    try {
      await api.createPatient(payload);
      setForm({ ...EMPTY_FORM });
      setShowForm(false);
      toast("Patient registered", "success");
      load();
    } catch (e: any) {
      setError(e.message);
      toast(e.message || "Could not register patient", "error");
    } finally {
      setSaving(false);
    }
  }

  const age = ageFromDob(form.date_of_birth);
  const canSubmit = form.full_name.trim() && form.phone.trim();

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-4xl md:text-5xl font-serif font-semibold text-ink tracking-tight leading-[1.05]">Patients</h2>
          <p className="text-sm text-muted mt-2">Search, add, and manage patient records.</p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/patients/import"
            className="text-sm border border-line px-4 py-2.5 rounded-lg hover:bg-paper text-ink"
          >
            Import old records
          </Link>
          <button
            onClick={() => setShowForm(true)}
            className="btn-glow bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150"
          >
            + New patient
          </button>
        </div>
      </div>

      <label htmlFor="patient-search" className="sr-only">Search patients</label>
      <input
        id="patient-search"
        placeholder="Search by name or phone..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-line rounded-lg px-4 py-2.5 text-sm mb-5 bg-surface shadow-card focus:outline-none focus:ring-2 focus:ring-primary/30"
      />

      {error && !showForm && <p className="text-sm text-danger mb-4" role="alert">{error}</p>}

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {patients.length === 0 && <p className="px-5 py-4 text-sm text-muted">No patients found.</p>}
        {patients.map((p) => (
          <Link
            key={p.id}
            href={`/patients/${p.id}`}
            className="px-5 py-3.5 flex items-center gap-4 hover:bg-paper transition-colors block"
          >
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium text-sm shrink-0">
              {p.full_name.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-ink font-medium text-sm">{p.full_name}</p>
              <p className="text-muted text-xs">
                {p.phone}
                {p.chief_complaint ? ` · ${p.chief_complaint}` : ""}
              </p>
            </div>
            {p.chief_complaint && (
              <span className="hidden sm:inline text-xs text-clinical bg-clinical/10 px-2 py-1 rounded-full whitespace-nowrap">
                {p.chief_complaint}
              </span>
            )}
            {p.allergies && (
              <span className="text-xs text-accent bg-accent/10 px-2 py-1 rounded-full whitespace-nowrap">⚠ {p.allergies}</span>
            )}
          </Link>
        ))}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New patient registration">
        <p className="text-xs text-muted -mt-2 mb-4">
          Just the essentials to get started — you can add clinical details later.
        </p>
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="pf-name" className="block text-xs font-medium text-ink mb-1">
              Full name <span className="text-danger">*</span>
            </label>
            <input
              id="pf-name"
              required
              autoFocus
              placeholder="e.g. Priya Sharma"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pf-phone" className="block text-xs font-medium text-ink mb-1">
                Mobile number <span className="text-danger">*</span>
              </label>
              <input
                id="pf-phone"
                required
                type="tel"
                inputMode="tel"
                placeholder="10-digit mobile"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <div>
              <label htmlFor="pf-gender" className="block text-xs font-medium text-ink mb-1">Gender</label>
              <select
                id="pf-gender"
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value="">Select…</option>
                {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pf-dob" className="block text-xs font-medium text-ink mb-1">
                Date of birth {age && <span className="text-muted font-normal">· {age}</span>}
              </label>
              <input
                id="pf-dob"
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={form.date_of_birth}
                onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })}
                className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <div>
              <label htmlFor="pf-address" className="block text-xs font-medium text-ink mb-1">Address / City</label>
              <input
                id="pf-address"
                placeholder="e.g. Andheri, Mumbai"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink mb-1.5">Chief complaint / reason for visit</label>
            <div className="flex flex-wrap gap-1.5 mb-2" role="group" aria-label="Common reasons for visit">
              {CHIEF_COMPLAINTS.map((c) => {
                const active = form.chief_complaint === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm({ ...form, chief_complaint: active ? "" : c })}
                    aria-pressed={active}
                    className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                      active
                        ? "bg-primary text-white border-primary"
                        : "border-line text-muted hover:text-ink hover:border-muted"
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
            <input
              aria-label="Chief complaint"
              placeholder="Or type another reason…"
              value={form.chief_complaint}
              onChange={(e) => setForm({ ...form, chief_complaint: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          {error && showForm && <p className="text-sm text-danger" role="alert">{error}</p>}

          <button
            type="submit"
            disabled={!canSubmit || saving}
            className="w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-md hover:bg-primaryDark transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "Registering…" : "Register patient"}
          </button>
        </form>
      </Modal>
    </div>
  );
}

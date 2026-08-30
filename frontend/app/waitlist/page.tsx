"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";

const WAITLIST_TABS = ["waiting", "contacted", "scheduled", "expired"] as const;

export default function WaitlistPage() {
  const [entries, setEntries] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof WAITLIST_TABS)[number]>("waiting");
  const [form, setForm] = useState({ patient_id: "", doctor_id: "", reason: "" });

  async function loadAll() {
    try {
      const [e, p, d] = await Promise.all([api.listWaitlist(tab), api.listPatients(), api.listDoctors()]);
      setEntries(e);
      setPatients(p);
      setDoctors(d);
    } catch (err: any) {
      setError(err.message);
    }
  }

  useEffect(() => { loadAll(); }, [tab]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.addToWaitlist(form);
      setShowForm(false);
      setForm({ patient_id: "", doctor_id: "", reason: "" });
      setTab("waiting");
      loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function updateStatus(id: string, status: string) {
    // Optimistic: drop the row from the current tab immediately (it now belongs
    // to a different status tab), so the change feels instant instead of waiting
    // on a full refetch from a cold-start serverless backend.
    if (status !== tab) setEntries((prev) => prev.filter((e) => e.id !== id));
    try {
      await api.updateWaitlistStatus(id, status);
    } catch (err: any) {
      setError(err.message);
    }
    loadAll();
  }

  const patientName = (id: string) => patients.find((p) => p.id === id)?.full_name || "Unknown";

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Waitlist</h2>
        <button onClick={() => setShowForm(true)} className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150">
          + Add to waitlist
        </button>
      </div>
      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="flex gap-6 border-b border-line mb-4">
        {WAITLIST_TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`text-sm pb-3 border-b-2 capitalize transition-colors ${tab === t ? "border-primary text-primary font-medium" : "border-transparent text-muted"}`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {entries.length === 0 && <p className="px-5 py-4 text-sm text-muted">No <span className="capitalize">{tab}</span> entries. Changing an entry&apos;s status moves it to that tab.</p>}
        {entries.map((w) => (
          <div key={w.id} className="px-5 py-3.5 flex items-center justify-between text-sm">
            <div>
              <p className="text-ink font-medium">{patientName(w.patient_id)}</p>
              <p className="text-muted text-xs">{w.reason || "No reason given"}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={w.status} />
              <select value={w.status} onChange={(e) => updateStatus(w.id, e.target.value)} className="text-xs border border-line rounded-md px-2 py-1">
                {["waiting", "contacted", "scheduled", "expired"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
        ))}
      </div>
      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add to waitlist">
        <form onSubmit={handleCreate} className="space-y-3">
          <select required value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            <option value="">Select patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
          <select value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            <option value="">Any doctor</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <input placeholder="Reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">Add</button>
        </form>
      </Modal>
    </div>
  );
}

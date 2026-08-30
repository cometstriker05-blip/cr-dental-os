"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";

const CASE_TYPES = ["crown", "bridge", "implant", "denture", "aligner", "other"];
const STATUSES = ["submitted", "in_progress", "quality_check", "ready", "delivered", "cancelled"];

export default function LabPage() {
  const [cases, setCases] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ patient_id: "", doctor_id: "", case_type: "crown", tooth_numbers: "", external_lab_name: "", notes: "" });

  async function loadAll() {
    try {
      const [c, p, d] = await Promise.all([api.listLabCases(), api.listPatients(), api.listDoctors()]);
      setCases(c);
      setPatients(p);
      setDoctors(d);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createLabCase(form);
      setShowForm(false);
      setForm({ patient_id: "", doctor_id: "", case_type: "crown", tooth_numbers: "", external_lab_name: "", notes: "" });
      loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function updateStatus(id: string, status: string) {
    try {
      await api.updateLabCase(id, { status });
      loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  const patientName = (id: string) => patients.find((p) => p.id === id)?.full_name || "Unknown";

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Treatments & Lab Cases</h2>
          <p className="text-sm text-muted">Track crown/bridge/implant work sent to external labs.</p>
        </div>
        <button onClick={() => setShowForm(true)} className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150">
          + New lab case
        </button>
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {cases.length === 0 && <p className="px-5 py-4 text-sm text-muted">No lab cases yet.</p>}
        {cases.map((c) => (
          <div key={c.id} className="px-5 py-4 flex items-center justify-between text-sm">
            <div>
              <p className="text-ink font-medium">{patientName(c.patient_id)} — {c.case_type}</p>
              <p className="text-muted text-xs">Tooth {c.tooth_numbers || "—"} · {c.external_lab_name || "In-house"}</p>
            </div>
            <select
              value={c.status}
              onChange={(e) => updateStatus(c.id, e.target.value)}
              className="text-xs border border-line rounded-md px-2 py-1.5"
            >
              {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
            </select>
          </div>
        ))}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New lab case">
        <form onSubmit={handleCreate} className="space-y-3">
          <select required value={form.patient_id} onChange={(e) => setForm({ ...form, patient_id: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            <option value="">Select patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
          <select required value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            <option value="">Select doctor</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select value={form.case_type} onChange={(e) => setForm({ ...form, case_type: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            {CASE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input placeholder="Tooth numbers (e.g. 36, 37)" value={form.tooth_numbers} onChange={(e) => setForm({ ...form, tooth_numbers: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <input placeholder="External lab name" value={form.external_lab_name} onChange={(e) => setForm({ ...form, external_lab_name: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <textarea placeholder="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" rows={3} />
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">Submit case</button>
        </form>
      </Modal>
    </div>
  );
}

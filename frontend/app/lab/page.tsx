"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import { statusLabel } from "@/components/StatusBadge";
import Segmented from "@/components/Segmented";
import { Plus } from "lucide-react";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import PatientPicker, { type PickedPatient } from "@/components/PatientPicker";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { dateKey, formatDate, titleCase } from "@/lib/format";

const CASE_TYPES = ["crown", "bridge", "implant", "denture", "aligner", "other"];
const STATUSES = ["submitted", "in_progress", "quality_check", "ready", "delivered", "cancelled"];
const OPEN = new Set(["submitted", "in_progress", "quality_check", "ready"]);
const input = "w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink";

export default function LabPage() {
  const { toast } = useToast();
  const [cases, setCases] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [tab, setTab] = useState<"open" | "done">("open");
  const [showForm, setShowForm] = useState(false);
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [form, setForm] = useState({ doctor_id: "", case_type: "crown", tooth_numbers: "", external_lab_name: "", expected_delivery: "", notes: "" });
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      setCases(await api.listLabCases());
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  useEffect(() => {
    load();
    api.listDoctors().then(setDoctors).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const today = dateKey(new Date());
  const labNames = useMemo(() => Array.from(new Set(cases.map((c) => c.external_lab_name).filter(Boolean))), [cases]);
  const shown = cases.filter((c) => (tab === "open" ? OPEN.has(c.status) : !OPEN.has(c.status)));
  const overdue = cases.filter((c) => OPEN.has(c.status) && c.expected_delivery && c.expected_delivery < today).length;
  const ready = cases.filter((c) => c.status === "ready").length;

  function openForm() {
    setPatient(null);
    setForm({ doctor_id: doctors.length === 1 ? doctors[0].id : "", case_type: "crown", tooth_numbers: "", external_lab_name: "", expected_delivery: "", notes: "" });
    setShowForm(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!patient) return toast("Choose a patient", "error");
    setSaving(true);
    try {
      await api.createLabCase({ ...form, patient_id: patient.id, expected_delivery: form.expected_delivery || null });
      setShowForm(false);
      toast("Lab case recorded", "success");
      load();
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(c: any, status: string) {
    setCases((prev) => prev.map((x) => (x.id === c.id ? { ...x, status } : x)));
    try {
      await api.updateLabCase(c.id, { status });
      if (status === "ready") toast(`${c.patient_name}'s ${c.case_type} is back from the lab. Call to book the fitting`, "info");
    } catch (err: any) {
      toast(err.message, "error");
    }
    load();
  }

  return (
    <div>
      <PageHeader
        title="Lab work"
        actions={<><Button onClick={openForm}><Plus size={16} /> New lab case</Button></>}
      />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-4">
        <Segmented label="Lab cases" value={tab} onChange={setTab} options={[["open", "At the lab"], ["done", "Delivered or cancelled"]] as const} />
        {tab === "open" && (overdue > 0 || ready > 0) && (
          <p className="text-[13px] text-muted">
            {overdue > 0 && <span className="text-danger font-medium">{overdue} overdue</span>}
            {overdue > 0 && ready > 0 && " \u00b7 "}
            {ready > 0 && <span className="text-clinical font-medium">{ready} ready to fit</span>}
          </p>
        )}
      </div>

      <div className="border border-line rounded-xl bg-surface divide-y divide-line">
        {shown.length === 0 && <p className="px-5 py-10 text-sm text-muted text-center">{tab === "open" ? "No cases at the lab right now." : "Nothing here yet."}</p>}
        {shown.map((c) => {
          const late = OPEN.has(c.status) && c.expected_delivery && c.expected_delivery < today;
          return (
            <div key={c.id} className="px-4 py-3 flex flex-wrap items-center gap-4 text-sm">
              <div className="flex-1 min-w-[14rem]">
                <p className="font-medium">
                  <Link href={`/patients/${c.patient_id}`} className="text-ink hover:underline underline-offset-2">{c.patient_name || "Patient"}</Link>
                  <span className="text-muted"> · {titleCase(c.case_type)}{c.tooth_numbers ? ` · tooth ${c.tooth_numbers}` : ""}</span>
                </p>
                <p className="text-muted text-[13px]">
                  {c.external_lab_name || "In-house"} · sent {formatDate(c.submitted_at)}
                  {c.doctor_name ? ` · ${c.doctor_name}` : ""}
                </p>
                {c.notes && <p className="text-xs text-muted mt-0.5">{c.notes}</p>}
              </div>
              <div className="text-[13px] text-right w-44 whitespace-nowrap">
                {c.status === "delivered" ? (
                  <span className="text-success">Delivered {formatDate(c.delivered_at)}</span>
                ) : c.expected_delivery ? (
                  <span className={late ? "text-danger font-medium" : "text-muted"}>{late ? "Overdue · " : "Due "}{formatDate(c.expected_delivery)}</span>
                ) : (
                  <span className="text-muted">No due date</span>
                )}
              </div>
              <select aria-label="Status" value={c.status} onChange={(e) => updateStatus(c, e.target.value)}
                className="text-[13px] border rounded-md pl-2.5 h-8 bg-surface text-ink w-40">
                {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
            </div>
          );
        })}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New lab case">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <Label>Patient</Label>
            <PatientPicker value={patient} onChange={setPatient} autoFocus allowCreate={false} />
          </div>
          <div>
            <Label htmlFor="lab-doctor">Doctor</Label>
            <select id="lab-doctor" required value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })} className={input}>
              <option value="">Select doctor</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div>
            <Label>Work type</Label>
            <div className="flex flex-wrap gap-1.5">
              {CASE_TYPES.map((t) => (
                <button key={t} type="button" onClick={() => setForm({ ...form, case_type: t })}
                  className={`px-3 py-1.5 rounded-md border text-xs ${form.case_type === t ? "border-clinical bg-clinical/10 text-clinical font-medium" : "border-line text-muted hover:text-ink"}`}>
                  {titleCase(t)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="lab-teeth">Teeth (FDI)</Label>
              <input id="lab-teeth" placeholder="e.g. 36, 37" value={form.tooth_numbers} onChange={(e) => setForm({ ...form, tooth_numbers: e.target.value })} className={input} />
            </div>
            <div>
              <Label htmlFor="lab-due">Expected back</Label>
              <input id="lab-due" type="date" min={today} value={form.expected_delivery} onChange={(e) => setForm({ ...form, expected_delivery: e.target.value })} className={input} />
            </div>
          </div>
          <div>
            <Label htmlFor="lab-name">Lab</Label>
            <input id="lab-name" list="lab-names" placeholder="Lab name" value={form.external_lab_name} onChange={(e) => setForm({ ...form, external_lab_name: e.target.value })} className={input} />
            <datalist id="lab-names">{labNames.map((n) => <option key={n} value={n} />)}</datalist>
          </div>
          <div>
            <Label htmlFor="lab-notes">Instructions / shade</Label>
            <textarea id="lab-notes" rows={2} placeholder="e.g. Zirconia, shade A2" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={input} />
          </div>
          <Button type="submit" className="w-full" disabled={saving}>{saving ? "Saving…" : "Record lab case"}</Button>
        </form>
      </Modal>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import Odontogram from "@/components/Odontogram";
import SlideOver from "@/components/SlideOver";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";
import PatientForm from "@/components/PatientForm";
import BookingModal from "@/components/BookingModal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { printPrescription, printInvoice } from "@/lib/print";
import { INTEGRATIONS_ENABLED } from "@/lib/config";
import { ageFrom, dayLabel, formatDate, formatDateTime, formatINR, formatTime, phoneForLinks, titleCase } from "@/lib/format";

const CONDITIONS = ["healthy", "caries", "filled", "crown", "implant", "bridge", "root_canal", "extracted", "missing"];
const TABS = ["Overview", "Clinical", "Treatment Plans", "Visits", "Billing", "Documents"] as const;
type Tab = (typeof TABS)[number];
const DOC_CATEGORIES = ["xray", "opg", "photo", "consent", "report", "other"] as const;
const PLAN_ITEM_STATUSES = ["proposed", "accepted", "done", "cancelled"] as const;
const PLAN_STATUSES = ["draft", "proposed", "accepted", "in_progress", "completed", "cancelled"] as const;

// Common dental prescriptions. `avoidIf` flags a clash with a recorded allergy.
const RX_TEMPLATES: { label: string; line: string; avoidIf?: RegExp }[] = [
  { label: "Amoxicillin 500", line: "Cap. Amoxicillin 500 mg — 1 cap three times a day × 5 days", avoidIf: /penicillin|amoxi/i },
  { label: "Augmentin 625", line: "Tab. Amoxicillin + Clavulanic acid 625 mg — 1 tab twice a day × 5 days", avoidIf: /penicillin|amoxi/i },
  { label: "Azithromycin 500", line: "Tab. Azithromycin 500 mg — 1 tab once a day × 3 days" },
  { label: "Metronidazole 400", line: "Tab. Metronidazole 400 mg — 1 tab three times a day × 5 days" },
  { label: "Ibuprofen 400", line: "Tab. Ibuprofen 400 mg — 1 tab twice a day after food × 3 days", avoidIf: /nsaid|ibuprofen|aspirin/i },
  { label: "Aceclofenac + PCM", line: "Tab. Aceclofenac 100 mg + Paracetamol 325 mg — 1 tab twice a day after food × 3 days", avoidIf: /nsaid|aceclofenac/i },
  { label: "Paracetamol 650", line: "Tab. Paracetamol 650 mg — 1 tab when needed for pain (max 4 a day)" },
  { label: "Pantoprazole 40", line: "Tab. Pantoprazole 40 mg — 1 tab before breakfast × 5 days" },
  { label: "Chlorhexidine rinse", line: "Chlorhexidine 0.2% mouthwash — 10 ml rinse twice a day × 7 days" },
];

function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="min-w-[7rem]">
      <p className="text-[10px] uppercase tracking-wider text-muted">{label}</p>
      <p className={`text-sm font-medium ${tone || "text-ink"}`}>{value}</p>
    </div>
  );
}

export default function PatientDetailPage() {
  const params = useParams();
  const router = useRouter();
  const patientId = params.id as string;
  const { toast } = useToast();

  const [me, setMe] = useState<any>(null);
  const [patient, setPatient] = useState<any>(null);
  const [timeline, setTimeline] = useState<any>(null);
  const [chart, setChart] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Overview");

  const [editing, setEditing] = useState(false);
  const [booking, setBooking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [panelOpen, setPanelOpen] = useState(false);
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);
  const [toothForm, setToothForm] = useState({ condition: "caries", notes: "" });

  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteForm, setNoteForm] = useState({ note: "", prescription: "" });
  const [savingNote, setSavingNote] = useState(false);

  const [plans, setPlans] = useState<any[]>([]);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planForm, setPlanForm] = useState<{ title: string; notes: string; items: { description: string; tooth_number: string; cost: string }[] }>({
    title: "", notes: "", items: [{ description: "", tooth_number: "", cost: "" }],
  });
  const [newItem, setNewItem] = useState<Record<string, { description: string; tooth_number: string; cost: string }>>({});

  const [documents, setDocuments] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadCategory, setUploadCategory] = useState<string>("xray");

  const loadAll = useCallback(async () => {
    try {
      const [p, t, c] = await Promise.all([api.getPatient(patientId), api.patientTimeline(patientId), api.dentalChart(patientId)]);
      setPatient(p);
      setTimeline(t);
      setChart(c);
    } catch (e: any) {
      setError(e.message);
    }
  }, [patientId]);

  // Newer features load separately and fail soft, so a missing table or
  // unconfigured storage degrades one tab instead of the whole chart.
  const loadExtras = useCallback(() => {
    api.listTreatmentPlans(patientId).then(setPlans).catch(() => setPlans([]));
    if (INTEGRATIONS_ENABLED) api.listDocuments(patientId).then(setDocuments).catch(() => setDocuments([]));
  }, [patientId]);

  useEffect(() => {
    loadAll();
    loadExtras();
    api.listDoctors().then(setDoctors).catch(() => {});
    api.me().then((u) => {
      setMe(u);
      if (u.role === "doctor") setTab("Clinical");
    }).catch(() => {});
  }, [loadAll, loadExtras]);

  const appointments: any[] = timeline?.appointments || [];
  const invoices: any[] = timeline?.invoices || [];
  const notes: any[] = timeline?.clinical_notes || [];

  const facts = useMemo(() => {
    const now = Date.now();
    const upcoming = appointments
      .filter((a) => new Date(a.end_time).getTime() >= now && !["cancelled", "no_show", "completed"].includes(a.status))
      .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
    const past = appointments.filter(
      (a) => (a.status === "completed" || new Date(a.end_time).getTime() < now) && !["cancelled", "no_show"].includes(a.status)
    );
    const due = invoices.reduce((s, i) => s + Math.max(0, (i.total || 0) - (i.amount_paid || 0)), 0);
    const billed = invoices.reduce((s, i) => s + (i.total || 0), 0);
    return { next: upcoming[0], lastVisit: past[0], visits: past.length, due, billed };
  }, [appointments, invoices]);

  function openToothPanel(toothNumber: number) {
    setSelectedTooth(toothNumber);
    const latest = chart.filter((c) => c.tooth_number === toothNumber).sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : -1))[0];
    setToothForm({ condition: latest?.condition || "caries", notes: "" });
    setPanelOpen(true);
  }

  async function saveTooth() {
    if (selectedTooth === null) return;
    try {
      await api.addChartEntry({ patient_id: patientId, tooth_number: selectedTooth, condition: toothForm.condition, notes: toothForm.notes || undefined });
      setPanelOpen(false);
      toast(`Tooth ${selectedTooth} recorded as ${titleCase(toothForm.condition)}`, "success");
      loadAll();
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  const rxClashes = useMemo(() => {
    const allergies = patient?.allergies || "";
    if (!allergies) return [];
    return RX_TEMPLATES.filter((t) => t.avoidIf && t.avoidIf.test(allergies) && noteForm.prescription.includes(t.line));
  }, [patient?.allergies, noteForm.prescription]);

  function addRx(line: string) {
    setNoteForm((f) => {
      const existing = f.prescription.trim();
      const n = existing ? existing.split("\n").filter(Boolean).length + 1 : 1;
      return { ...f, prescription: `${existing ? existing + "\n" : ""}${n}. ${line}` };
    });
  }

  async function saveNote(e: React.FormEvent) {
    e.preventDefault();
    setSavingNote(true);
    try {
      await api.createClinicalNote({ patient_id: patientId, note: noteForm.note, prescription: noteForm.prescription || undefined });
      setNoteForm({ note: "", prescription: "" });
      setShowNoteForm(false);
      toast("Note saved", "success");
      loadAll();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSavingNote(false);
    }
  }

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    setSavingPlan(true);
    try {
      const items = planForm.items
        .filter((it) => it.description.trim())
        .map((it) => ({ description: it.description.trim(), tooth_number: it.tooth_number ? Number(it.tooth_number) : undefined, cost: it.cost ? Number(it.cost) : 0 }));
      await api.createTreatmentPlan({ patient_id: patientId, title: planForm.title, notes: planForm.notes || undefined, items });
      setPlanForm({ title: "", notes: "", items: [{ description: "", tooth_number: "", cost: "" }] });
      setShowPlanForm(false);
      loadExtras();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSavingPlan(false);
    }
  }

  async function setItemStatus(itemId: string, status: string) {
    setPlans((prev) => prev.map((pl) => ({ ...pl, items: pl.items.map((it: any) => (it.id === itemId ? { ...it, status } : it)) })));
    try { await api.updateTreatmentPlanItem(itemId, { status }); } catch (e: any) { toast(e.message, "error"); loadExtras(); }
  }

  async function setPlanStatus(planId: string, status: string) {
    setPlans((prev) => prev.map((pl) => (pl.id === planId ? { ...pl, status } : pl)));
    try { await api.updateTreatmentPlan(planId, { status }); } catch (e: any) { toast(e.message, "error"); loadExtras(); }
  }

  async function addItemToPlan(planId: string) {
    const it = newItem[planId];
    if (!it?.description?.trim()) return;
    try {
      await api.addTreatmentPlanItem(planId, { description: it.description.trim(), tooth_number: it.tooth_number ? Number(it.tooth_number) : undefined, cost: it.cost ? Number(it.cost) : 0 });
      setNewItem({ ...newItem, [planId]: { description: "", tooth_number: "", cost: "" } });
      loadExtras();
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  async function convertPlan(planId: string) {
    try {
      const inv = await api.convertTreatmentPlanToInvoice(planId);
      toast(`Invoice ${inv.invoice_number} created`, "success");
      loadAll();
      loadExtras();
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  async function uploadDoc(file: File) {
    setUploading(true);
    try { await api.uploadDocument(patientId, uploadCategory, file); loadExtras(); toast("Uploaded", "success"); }
    catch (e: any) { toast(e.message, "error"); }
    finally { setUploading(false); }
  }

  async function deleteDoc(docId: string) {
    if (!confirm("Delete this document permanently?")) return;
    try { await api.deleteDocument(docId); setDocuments((prev) => prev.filter((d) => d.id !== docId)); }
    catch (e: any) { toast(e.message, "error"); }
  }

  async function deletePatient() {
    try {
      await api.deletePatient(patientId);
      toast("Patient record deleted", "success");
      router.replace("/patients");
    } catch (e: any) {
      setConfirmDelete(false);
      toast(e.message, "error");
    }
  }

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!patient) return <p className="text-sm text-muted">Loading…</p>;

  const age = ageFrom(patient.date_of_birth);
  const waNumber = phoneForLinks(patient.phone);
  const canBill = me && ["admin", "receptionist"].includes(me.role);
  const visibleTabs = TABS.filter((t) => INTEGRATIONS_ENABLED || t !== "Documents");
  const chartByTooth = [...chart].sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : -1));

  return (
    <div>
      {/* Header */}
      <div className="border border-line rounded-xl bg-surface shadow-card p-5 mb-5">
        <div className="flex flex-col md:flex-row md:items-start gap-4">
          <div className="w-14 h-14 rounded-full bg-clinical/10 flex items-center justify-center text-clinical font-serif text-2xl shrink-0">
            {patient.full_name.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-2xl md:font-display text-[1.75rem] md:text-[2rem] leading-tight font-semibold text-ink">{patient.full_name}</h2>
            <p className="text-sm text-muted">
              {[age != null ? `${age} yrs` : null, patient.gender, patient.phone, patient.address].filter(Boolean).join(" · ")}
            </p>
            {patient.chief_complaint && <p className="text-sm text-clinical mt-1">Came for: {patient.chief_complaint}</p>}
          </div>
          <div className="flex flex-wrap gap-2 md:justify-end">
            <Button size="sm" onClick={() => setBooking(true)}>Book visit</Button>
            {canBill && (
              <Button asChild size="sm" variant="outline"><Link href={`/billing?new=1&patient=${patient.id}`}>New invoice</Link></Button>
            )}
            <Button asChild size="sm" variant="outline"><a href={`tel:+${waNumber}`}>Call</a></Button>
            <Button asChild size="sm" variant="outline"><a href={`https://wa.me/${waNumber}`} target="_blank" rel="noreferrer">WhatsApp</a></Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
          </div>
        </div>

        {(patient.allergies || patient.medical_history || patient.current_medications) && (
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {patient.allergies && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-danger">⚠ Allergies</p>
                <p className="text-sm text-ink">{patient.allergies}</p>
              </div>
            )}
            {patient.medical_history && (
              <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-warning">Medical</p>
                <p className="text-sm text-ink">{patient.medical_history}</p>
              </div>
            )}
            {patient.current_medications && (
              <div className="rounded-lg border border-line bg-paper px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-muted">Medications</p>
                <p className="text-sm text-ink">{patient.current_medications}</p>
              </div>
            )}
          </div>
        )}

        <div className="mt-4 pt-4 border-t border-line flex flex-wrap gap-x-8 gap-y-3">
          <Stat
            label="Next visit"
            value={facts.next ? `${dayLabel(facts.next.start_time)}, ${formatTime(facts.next.start_time)}` : "Not booked"}
            tone={facts.next ? "text-clinical" : "text-muted"}
          />
          <Stat label="Last visit" value={facts.lastVisit ? formatDate(facts.lastVisit.start_time) : "—"} />
          <Stat label="Visits" value={facts.visits} />
          <Stat label="Balance due" value={facts.due > 0 ? formatINR(facts.due) : "Nil"} tone={facts.due > 0 ? "text-warning" : "text-success"} />
          <Stat label="Patient since" value={formatDate(patient.created_at)} />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-6 border-b border-line mb-6 overflow-x-auto" role="tablist">
        {visibleTabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`text-sm pb-3 border-b-2 transition-colors whitespace-nowrap ${tab === t ? "border-clinical text-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}>
            {t}
            {t === "Treatment Plans" && plans.length > 0 && <span className="ml-1 text-muted">({plans.length})</span>}
            {t === "Billing" && facts.due > 0 && <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-warning align-middle" />}
          </button>
        ))}
      </div>

      {tab === "Overview" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="border border-line rounded-xl bg-surface shadow-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-medium text-ink">Details</h3>
              <button onClick={() => setEditing(true)} className="text-xs text-clinical hover:underline">Edit</button>
            </div>
            <dl className="text-sm grid grid-cols-[8rem_1fr] gap-y-2">
              <dt className="text-muted">Phone</dt><dd>{patient.phone}</dd>
              <dt className="text-muted">Email</dt><dd>{patient.email || "—"}</dd>
              <dt className="text-muted">Date of birth</dt><dd>{patient.date_of_birth ? `${formatDate(patient.date_of_birth)}${age != null ? ` (${age} yrs)` : ""}` : "—"}</dd>
              <dt className="text-muted">Gender</dt><dd>{patient.gender || "—"}</dd>
              <dt className="text-muted">Address</dt><dd>{patient.address || "—"}</dd>
              <dt className="text-muted">Insurance</dt><dd>{patient.insurance_provider ? `${patient.insurance_provider}${patient.insurance_policy_number ? ` · ${patient.insurance_policy_number}` : ""}` : "None"}</dd>
            </dl>
          </div>
          <div className="border border-line rounded-xl bg-surface shadow-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-medium text-ink">Medical history</h3>
              <button onClick={() => setEditing(true)} className="text-xs text-clinical hover:underline">Update</button>
            </div>
            <dl className="text-sm grid grid-cols-[8rem_1fr] gap-y-2">
              <dt className="text-muted">Allergies</dt><dd className={patient.allergies ? "text-danger font-medium" : "text-muted"}>{patient.allergies || "None recorded"}</dd>
              <dt className="text-muted">Conditions</dt><dd className={patient.medical_history ? "" : "text-muted"}>{patient.medical_history || "None recorded"}</dd>
              <dt className="text-muted">Medications</dt><dd className={patient.current_medications ? "" : "text-muted"}>{patient.current_medications || "None recorded"}</dd>
              <dt className="text-muted">Dental history</dt><dd className={patient.dental_history ? "" : "text-muted"}>{patient.dental_history || "None recorded"}</dd>
            </dl>
            {!patient.allergies && !patient.medical_history && (
              <p className="mt-4 text-xs text-warning bg-warning/10 rounded-md px-3 py-2">
                No medical history on file yet — please confirm allergies and conditions before treatment.
              </p>
            )}
          </div>
          <div className="md:col-span-2 border border-line rounded-xl bg-surface shadow-card p-5">
            <h3 className="text-sm font-medium text-ink mb-3">Latest clinical note</h3>
            {notes[0] ? (
              <div>
                <p className="text-xs text-muted mb-1">{formatDateTime(notes[0].created_at)}{notes[0].doctor_name ? ` · ${notes[0].doctor_name}` : ""}</p>
                <p className="text-sm text-ink whitespace-pre-wrap">{notes[0].note}</p>
              </div>
            ) : (
              <p className="text-sm text-muted">No notes yet. <button onClick={() => setTab("Clinical")} className="text-clinical hover:underline">Open clinical record →</button></p>
            )}
          </div>
          {me?.role === "admin" && (
            <div className="md:col-span-2 text-right">
              <button onClick={() => setConfirmDelete(true)} className="text-xs text-muted hover:text-danger">Delete this record…</button>
            </div>
          )}
        </div>
      )}

      {tab === "Clinical" && (
        <div className="space-y-6">
          <div className="border border-line rounded-xl bg-surface p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <h3 className="text-base font-semibold text-ink">Tooth chart</h3>
              <p className="text-xs text-muted">FDI numbering · click a tooth to record a finding</p>
            </div>
            <Odontogram chartEntries={chart} onToothClick={openToothPanel} selectedTooth={panelOpen ? selectedTooth : null} />
            {chart.length > 0 && (
              <div className="mt-5 pt-4 border-t border-line">
                <p className="text-[11px] uppercase tracking-[0.12em] text-muted mb-2">Findings</p>
                <div className="grid sm:grid-cols-2 gap-x-6 max-h-56 overflow-y-auto">
                  {chartByTooth.map((c) => (
                    <button key={c.id} onClick={() => openToothPanel(c.tooth_number)}
                      className="flex items-center gap-3 text-sm py-1.5 text-left hover:text-clinical border-b border-line/60">
                      <span className="font-mono text-xs w-7 shrink-0 text-ink">{c.tooth_number}</span>
                      <span className="flex-1 truncate">{titleCase(c.condition)}{c.notes ? <span className="text-muted"> — {c.notes}</span> : null}</span>
                      <span className="text-xs text-muted shrink-0">{formatDate(c.recorded_at)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border border-line rounded-xl bg-surface shadow-card p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-medium text-ink">Consultation notes &amp; prescriptions</h3>
              <Button size="sm" onClick={() => setShowNoteForm(true)}>+ New note / Rx</Button>
            </div>
            {notes.length === 0 && <p className="text-sm text-muted">No consultation notes yet.</p>}
            <div className="space-y-3">
              {notes.map((n) => (
                <div key={n.id} className="border border-line rounded-lg p-4">
                  <div className="flex items-center justify-between mb-2 gap-3">
                    <span className="text-xs text-muted">{formatDateTime(n.created_at)}{n.doctor_name ? ` · ${n.doctor_name}` : ""}</span>
                    <button onClick={() => printPrescription(n, patient, n.doctor_name)} className="text-xs text-clinical hover:underline shrink-0">
                      Print {n.prescription ? "Rx" : "note"}
                    </button>
                  </div>
                  <p className="text-sm text-ink whitespace-pre-wrap">{n.note}</p>
                  {n.prescription && (
                    <div className="mt-3 pt-3 border-t border-line">
                      <p className="text-[10px] uppercase tracking-wider text-muted mb-1">℞ Prescription</p>
                      <p className="text-sm text-ink whitespace-pre-wrap">{n.prescription}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "Treatment Plans" && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted">Multi-visit plans with estimates. Mark items accepted, then bill them in one step.</p>
            <Button size="sm" onClick={() => setShowPlanForm(true)}>+ New plan</Button>
          </div>
          {plans.length === 0 && <p className="px-5 py-8 text-sm text-muted text-center border border-line rounded-xl bg-surface">No treatment plans yet.</p>}
          {plans.map((pl) => {
            const items: any[] = pl.items || [];
            const estimate = items.filter((i) => i.status !== "cancelled").reduce((s, i) => s + (i.cost || 0), 0);
            const acceptedTotal = items.filter((i) => i.status === "accepted" || i.status === "done").reduce((s, i) => s + (i.cost || 0), 0);
            const ni = newItem[pl.id] || { description: "", tooth_number: "", cost: "" };
            return (
              <div key={pl.id} className="border border-line rounded-xl bg-surface shadow-card p-5">
                <div className="flex items-start justify-between mb-3 gap-3">
                  <div>
                    <h3 className="text-base font-medium text-ink">{pl.title}</h3>
                    <p className="text-xs text-muted mt-0.5">{formatDate(pl.created_at)}{pl.notes ? ` · ${pl.notes}` : ""}</p>
                  </div>
                  <select aria-label="Plan status" value={pl.status} onChange={(e) => setPlanStatus(pl.id, e.target.value)}
                    className="text-xs border border-line rounded-md px-2 py-1 bg-surface text-ink shrink-0">
                    {PLAN_STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                  </select>
                </div>
                <div className="divide-y divide-line border-y border-line">
                  {items.length === 0 && <p className="py-2 text-xs text-muted">No items yet.</p>}
                  {items.map((it) => (
                    <div key={it.id} className={`py-2 flex items-center gap-3 text-sm ${it.status === "cancelled" ? "opacity-50 line-through" : ""}`}>
                      <div className="flex-1 min-w-0">
                        <span className="text-ink">{it.description}</span>
                        {it.tooth_number != null && <span className="text-muted text-xs ml-2">Tooth {it.tooth_number}</span>}
                      </div>
                      <span className="text-ink tabular-nums">{formatINR(it.cost)}</span>
                      <select aria-label="Item status" value={it.status} onChange={(e) => setItemStatus(it.id, e.target.value)}
                        className="text-xs border border-line rounded-md px-2 py-1 bg-surface text-ink">
                        {PLAN_ITEM_STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
                {!pl.invoice_id && (
                  <div className="flex flex-wrap items-end gap-2 mt-3">
                    <input placeholder="Add procedure…" aria-label="Procedure" value={ni.description}
                      onChange={(e) => setNewItem({ ...newItem, [pl.id]: { ...ni, description: e.target.value } })}
                      className="flex-1 min-w-[140px] border border-line rounded-md px-2 py-1.5 text-xs bg-surface text-ink" />
                    <input placeholder="Tooth" aria-label="Tooth" inputMode="numeric" value={ni.tooth_number}
                      onChange={(e) => setNewItem({ ...newItem, [pl.id]: { ...ni, tooth_number: e.target.value } })}
                      className="w-16 border border-line rounded-md px-2 py-1.5 text-xs bg-surface text-ink" />
                    <input placeholder="Cost ₹" aria-label="Cost" type="number" value={ni.cost}
                      onChange={(e) => setNewItem({ ...newItem, [pl.id]: { ...ni, cost: e.target.value } })}
                      className="w-24 border border-line rounded-md px-2 py-1.5 text-xs bg-surface text-ink" />
                    <Button size="sm" variant="outline" onClick={() => addItemToPlan(pl.id)}>Add</Button>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-3 border-t border-line">
                  <div className="text-sm">
                    <span className="text-muted">Estimate </span><span className="text-ink font-medium">{formatINR(estimate)}</span>
                    <span className="text-muted"> · Accepted </span><span className="text-clinical font-medium">{formatINR(acceptedTotal)}</span>
                  </div>
                  {pl.invoice_id ? (
                    <Link href={`/billing?invoice=${pl.invoice_id}`} className="text-xs text-success hover:underline">✓ Invoiced — view invoice</Link>
                  ) : canBill ? (
                    <Button size="sm" variant="secondary" onClick={() => convertPlan(pl.id)} disabled={acceptedTotal <= 0}>
                      Bill accepted items
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "Visits" && (
        <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
          {appointments.length === 0 && <p className="px-5 py-8 text-sm text-muted text-center">No appointments yet.</p>}
          {appointments.map((a) => (
            <Link key={a.id} href={`/appointments?open=${a.id}`} className="px-5 py-3 flex items-center gap-4 text-sm hover:bg-paper">
              <span className="w-40 shrink-0 text-ink tabular-nums">{formatDate(a.start_time)}, {formatTime(a.start_time)}</span>
              <span className="flex-1 min-w-0 truncate">
                <span className="text-ink">{a.reason || "Appointment"}</span>
                {a.doctor_name && <span className="text-muted"> · {a.doctor_name}</span>}
              </span>
              <StatusBadge status={a.status} />
            </Link>
          ))}
        </div>
      )}

      {tab === "Billing" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-6 text-sm">
            <span><span className="text-muted">Billed </span><span className="text-ink font-medium">{formatINR(facts.billed)}</span></span>
            <span><span className="text-muted">Due </span><span className={facts.due > 0 ? "text-warning font-medium" : "text-success"}>{facts.due > 0 ? formatINR(facts.due) : "Nil"}</span></span>
          </div>
          <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
            {invoices.length === 0 && <p className="px-5 py-8 text-sm text-muted text-center">No invoices yet.</p>}
            {invoices.map((i) => {
              const bal = Math.max(0, (i.total || 0) - (i.amount_paid || 0));
              return (
                <div key={i.id} className="px-5 py-3 flex items-center gap-4 text-sm">
                  <Link href={`/billing?invoice=${i.id}`} className="flex-1 min-w-0 hover:text-clinical">
                    <span className="text-ink font-mono text-xs">{i.invoice_number}</span>
                    <span className="text-muted text-xs ml-2">{formatDate(i.created_at)}</span>
                    <p className="text-xs text-muted truncate">{(i.items || []).map((it: any) => it.description).join(", ")}</p>
                  </Link>
                  <span className="tabular-nums text-ink">{formatINR(i.total)}</span>
                  <span className={`tabular-nums w-24 text-right ${bal > 0 ? "text-warning" : "text-muted"}`}>{bal > 0 ? `${formatINR(bal)} due` : "Paid"}</span>
                  <button onClick={() => printInvoice(i, patient)} className="text-xs text-clinical hover:underline">Print</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {INTEGRATIONS_ENABLED && tab === "Documents" && (
        <div className="space-y-5">
          <div className="border border-line rounded-xl bg-surface shadow-card p-5 flex flex-wrap items-center gap-3">
            <select aria-label="Document type" value={uploadCategory} onChange={(e) => setUploadCategory(e.target.value)}
              className="border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink">
              {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c === "opg" ? "OPG" : c === "xray" ? "X-ray" : titleCase(c)}</option>)}
            </select>
            <label className={`text-sm bg-primary text-white px-4 py-2 rounded-lg cursor-pointer hover:bg-primaryDark ${uploading ? "opacity-50 pointer-events-none" : ""}`}>
              {uploading ? "Uploading…" : "Upload file / X-ray"}
              <input type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadDoc(f); e.target.value = ""; }} />
            </label>
            <p className="text-xs text-muted">Images or PDFs, up to 25 MB. Stored privately.</p>
          </div>
          {documents.length === 0 ? (
            <p className="px-5 py-8 text-sm text-muted text-center border border-line rounded-xl bg-surface">No documents uploaded yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {documents.map((d) => {
                const isImage = (d.mime_type || "").startsWith("image/");
                return (
                  <div key={d.id} className="border border-line rounded-xl bg-surface shadow-card overflow-hidden group">
                    <a href={d.url || "#"} target="_blank" rel="noopener noreferrer" className="block aspect-square bg-paper flex items-center justify-center overflow-hidden">
                      {isImage && d.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.url} alt={d.filename} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                      ) : (
                        <span className="text-4xl">📄</span>
                      )}
                    </a>
                    <div className="p-2.5">
                      <p className="text-xs text-ink font-medium truncate" title={d.filename}>{d.filename}</p>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[10px] uppercase tracking-wider text-clinical bg-clinical/10 px-1.5 py-0.5 rounded">{d.category}</span>
                        <button onClick={() => deleteDoc(d.id)} className="text-[10px] text-danger hover:underline">Delete</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tooth panel */}
      <SlideOver
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        title={`Tooth ${selectedTooth}`}
        footer={<><Button variant="outline" className="flex-1" onClick={() => setPanelOpen(false)}>Cancel</Button><Button className="flex-1" onClick={saveTooth}>Save finding</Button></>}
      >
        <div className="space-y-5">
          <div>
            <Label>Condition</Label>
            <div className="grid grid-cols-3 gap-1.5">
              {CONDITIONS.map((c) => (
                <button key={c} type="button" onClick={() => setToothForm({ ...toothForm, condition: c })}
                  className={`px-2 py-2 rounded-md border text-xs ${toothForm.condition === c ? "border-clinical bg-clinical/10 text-clinical font-medium" : "border-line text-muted hover:text-ink"}`}>
                  {titleCase(c)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label htmlFor="tooth-notes">Notes</Label>
            <textarea id="tooth-notes" value={toothForm.notes} onChange={(e) => setToothForm({ ...toothForm, notes: e.target.value })} rows={3}
              placeholder="e.g. Deep caries, mesial surface" className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
          </div>
          {selectedTooth !== null && chart.some((c) => c.tooth_number === selectedTooth) && (
            <div>
              <p className="text-xs text-muted uppercase mb-2">History</p>
              <ul className="space-y-1.5">
                {chartByTooth.filter((c) => c.tooth_number === selectedTooth).map((c) => (
                  <li key={c.id} className="text-xs"><span className="text-muted">{formatDate(c.recorded_at)}</span> · <span className="text-ink">{titleCase(c.condition)}</span>{c.notes ? <span className="text-muted"> — {c.notes}</span> : null}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </SlideOver>

      {/* Note / Rx */}
      <Modal open={showNoteForm} onClose={() => setShowNoteForm(false)} title="New consultation note / prescription" wide>
        <form onSubmit={saveNote} className="space-y-4">
          {patient.allergies && (
            <p className="text-sm text-danger bg-danger/10 border border-danger/20 rounded-md px-3 py-2 font-medium">⚠ Allergies: {patient.allergies}</p>
          )}
          <div>
            <Label htmlFor="note-text">Findings, diagnosis &amp; treatment done <span className="text-danger">*</span></Label>
            <textarea id="note-text" required autoFocus rows={4} value={noteForm.note} onChange={(e) => setNoteForm({ ...noteForm, note: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
          </div>
          <div>
            <Label htmlFor="note-rx">Prescription (℞)</Label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {RX_TEMPLATES.map((t) => {
                const clash = t.avoidIf && patient.allergies && t.avoidIf.test(patient.allergies);
                return (
                  <button key={t.label} type="button" onClick={() => addRx(t.line)} title={clash ? "Conflicts with a recorded allergy" : t.line}
                    className={`text-xs px-2.5 py-1 rounded-full border ${clash ? "border-danger/40 text-danger line-through" : "border-line text-muted hover:text-ink"}`}>
                    + {t.label}
                  </button>
                );
              })}
            </div>
            <textarea id="note-rx" rows={5} value={noteForm.prescription} onChange={(e) => setNoteForm({ ...noteForm, prescription: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink font-mono" />
            {rxClashes.length > 0 && (
              <p role="alert" className="text-sm text-danger mt-2">
                ⚠ This prescription includes {rxClashes.map((c) => c.label).join(", ")}, which may conflict with the patient's recorded allergy ({patient.allergies}).
              </p>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={!noteForm.note.trim() || savingNote}>{savingNote ? "Saving…" : "Save note"}</Button>
        </form>
      </Modal>

      {/* Plan */}
      <Modal open={showPlanForm} onClose={() => setShowPlanForm(false)} title="New treatment plan" wide>
        <form onSubmit={savePlan} className="space-y-3">
          <div>
            <Label htmlFor="plan-title">Plan title</Label>
            <input id="plan-title" required autoFocus placeholder="e.g. Implant + crown, lower left" value={planForm.title}
              onChange={(e) => setPlanForm({ ...planForm, title: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
          </div>
          <input placeholder="Notes (optional)" aria-label="Notes" value={planForm.notes} onChange={(e) => setPlanForm({ ...planForm, notes: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
          <p className="text-xs font-medium text-muted uppercase tracking-wider pt-1">Procedures &amp; estimates</p>
          {planForm.items.map((it, idx) => (
            <div key={idx} className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <input placeholder="Procedure" aria-label="Procedure" value={it.description}
                onChange={(e) => setPlanForm({ ...planForm, items: planForm.items.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)) })}
                className="col-span-2 sm:col-span-3 w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
              <input placeholder="Tooth" aria-label="Tooth" inputMode="numeric" value={it.tooth_number}
                onChange={(e) => setPlanForm({ ...planForm, items: planForm.items.map((x, i) => (i === idx ? { ...x, tooth_number: e.target.value } : x)) })}
                className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
              <input placeholder="Cost ₹" aria-label="Cost" type="number" value={it.cost}
                onChange={(e) => setPlanForm({ ...planForm, items: planForm.items.map((x, i) => (i === idx ? { ...x, cost: e.target.value } : x)) })}
                className="col-span-1 sm:col-span-2 w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
            </div>
          ))}
          <button type="button" onClick={() => setPlanForm({ ...planForm, items: [...planForm.items, { description: "", tooth_number: "", cost: "" }] })}
            className="text-sm text-clinical hover:underline">+ Add procedure</button>
          <Button type="submit" className="w-full" disabled={!planForm.title.trim() || savingPlan}>{savingPlan ? "Saving…" : "Create plan"}</Button>
        </form>
      </Modal>

      <Modal open={editing} onClose={() => setEditing(false)} title={`Edit ${patient.full_name}`} wide>
        <PatientForm patient={patient} onSaved={(p) => { setPatient(p); setEditing(false); toast("Patient details saved", "success"); }} />
      </Modal>

      <BookingModal
        open={booking}
        onClose={() => setBooking(false)}
        doctors={doctors}
        initial={{ patient: { id: patient.id, full_name: patient.full_name, phone: patient.phone, date_of_birth: patient.date_of_birth } }}
        onSaved={(appt) => {
          setBooking(false);
          toast(`Booked for ${dayLabel(appt.start_time)}, ${formatTime(appt.start_time)}`, "success");
          loadAll();
        }}
      />

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${patient.full_name}?`}
        footer={<><Button variant="outline" onClick={() => setConfirmDelete(false)}>Keep</Button><Button variant="destructive" onClick={deletePatient}>Delete record</Button></>}
      >
        <p className="text-sm text-muted">
          Only for records created by mistake (like a duplicate). Patients with appointments, notes, invoices or other history can't be deleted.
        </p>
      </Modal>
    </div>
  );
}

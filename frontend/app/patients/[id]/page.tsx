"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import Odontogram from "@/components/Odontogram";
import SlideOver from "@/components/SlideOver";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";
import { printPrescription, printInvoice } from "@/lib/print";
import { INTEGRATIONS_ENABLED } from "@/lib/config";

const CONDITIONS = [
  "healthy", "caries", "filled", "crown", "implant", "bridge", "root_canal", "extracted", "missing",
];

const TABS = ["Patient Information", "Appointment History", "Medical Record", "Treatment Plans", "Documents", "Invoices"] as const;

const DOC_CATEGORIES = ["xray", "opg", "photo", "consent", "report", "other"] as const;

const PLAN_ITEM_STATUSES = ["proposed", "accepted", "done", "cancelled"] as const;
const PLAN_STATUSES = ["draft", "proposed", "accepted", "in_progress", "completed", "cancelled"] as const;
const inr = (n: number) => "₹" + (Number(n) || 0).toLocaleString("en-IN");

export default function PatientDetailPage() {
  const params = useParams();
  const patientId = params.id as string;

  const [patient, setPatient] = useState<any>(null);
  const [timeline, setTimeline] = useState<any>(null);
  const [chart, setChart] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<typeof TABS[number]>("Medical Record");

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
    title: "",
    notes: "",
    items: [{ description: "", tooth_number: "", cost: "" }],
  });
  const [newItem, setNewItem] = useState<Record<string, { description: string; tooth_number: string; cost: string }>>({});

  const [documents, setDocuments] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadCategory, setUploadCategory] = useState<string>("xray");

  async function loadAll() {
    try {
      const [p, t, c] = await Promise.all([
        api.getPatient(patientId),
        api.patientTimeline(patientId),
        api.dentalChart(patientId),
      ]);
      setPatient(p);
      setTimeline(t);
      setChart(c);
    } catch (e: any) {
      setError(e.message);
    }
  }

  // Newer features (treatment plans, documents) are loaded separately and
  // fault-tolerantly, so if their tables/storage aren't set up yet on the
  // server it degrades gracefully instead of breaking the whole patient page.
  async function loadExtras() {
    api.listTreatmentPlans(patientId).then(setPlans).catch(() => setPlans([]));
    if (INTEGRATIONS_ENABLED) {
      api.listDocuments(patientId).then(setDocuments).catch(() => setDocuments([]));
    }
  }

  useEffect(() => {
    loadAll();
    loadExtras();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  function openToothPanel(toothNumber: number) {
    setSelectedTooth(toothNumber);
    const existing = chart.find((c) => c.tooth_number === toothNumber);
    setToothForm({ condition: existing?.condition || "caries", notes: existing?.notes || "" });
    setPanelOpen(true);
  }

  async function saveTooth() {
    if (selectedTooth === null) return;
    try {
      await api.addChartEntry({
        patient_id: patientId,
        tooth_number: selectedTooth,
        condition: toothForm.condition,
        notes: toothForm.notes || undefined,
      });
      setPanelOpen(false);
      loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function saveNote(e: React.FormEvent) {
    e.preventDefault();
    setSavingNote(true);
    try {
      await api.createClinicalNote({
        patient_id: patientId,
        note: noteForm.note,
        prescription: noteForm.prescription || undefined,
      });
      setNoteForm({ note: "", prescription: "" });
      setShowNoteForm(false);
      loadAll();
    } catch (e: any) {
      setError(e.message);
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
        .map((it) => ({
          description: it.description.trim(),
          tooth_number: it.tooth_number ? Number(it.tooth_number) : undefined,
          cost: it.cost ? Number(it.cost) : 0,
        }));
      await api.createTreatmentPlan({ patient_id: patientId, title: planForm.title, notes: planForm.notes || undefined, items });
      setPlanForm({ title: "", notes: "", items: [{ description: "", tooth_number: "", cost: "" }] });
      setShowPlanForm(false);
      loadExtras();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSavingPlan(false);
    }
  }

  async function setItemStatus(itemId: string, status: string) {
    setPlans((prev) => prev.map((pl) => ({ ...pl, items: pl.items.map((it: any) => (it.id === itemId ? { ...it, status } : it)) })));
    try {
      await api.updateTreatmentPlanItem(itemId, { status });
    } catch (e: any) {
      setError(e.message);
      loadExtras();
    }
  }

  async function setPlanStatus(planId: string, status: string) {
    setPlans((prev) => prev.map((pl) => (pl.id === planId ? { ...pl, status } : pl)));
    try {
      await api.updateTreatmentPlan(planId, { status });
    } catch (e: any) {
      setError(e.message);
      loadExtras();
    }
  }

  async function addItemToPlan(planId: string) {
    const it = newItem[planId];
    if (!it?.description?.trim()) return;
    try {
      await api.addTreatmentPlanItem(planId, {
        description: it.description.trim(),
        tooth_number: it.tooth_number ? Number(it.tooth_number) : undefined,
        cost: it.cost ? Number(it.cost) : 0,
      });
      setNewItem({ ...newItem, [planId]: { description: "", tooth_number: "", cost: "" } });
      loadExtras();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function convertPlan(planId: string) {
    try {
      await api.convertTreatmentPlanToInvoice(planId);
      loadAll();
      loadExtras();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function uploadDoc(file: File) {
    setUploading(true);
    try {
      await api.uploadDocument(patientId, uploadCategory, file);
      loadExtras();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function deleteDoc(docId: string) {
    try {
      await api.deleteDocument(docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
    } catch (e: any) {
      setError(e.message);
    }
  }

  const notes: any[] = timeline?.clinical_notes || [];

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!patient) return <p className="text-sm text-muted">Loading...</p>;

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center text-primary font-serif text-xl">
          {patient.full_name.charAt(0)}
        </div>
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">{patient.full_name}</h2>
          <p className="text-sm text-muted">
            {patient.phone}
            {patient.chief_complaint ? ` · ${patient.chief_complaint}` : ""}
          </p>
        </div>
      </div>

      <div className="flex gap-6 border-b border-line mb-6">
        {TABS.filter((t) => INTEGRATIONS_ENABLED || t !== "Documents").map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`text-sm pb-3 border-b-2 transition-colors ${
              tab === t ? "border-primary text-primary font-medium" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Patient Information" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="border border-line rounded-xl bg-surface shadow-card p-5">
            <h3 className="text-sm font-medium text-ink mb-3">General info</h3>
            <dl className="text-sm space-y-2">
              <div><dt className="text-muted inline">Full name: </dt><dd className="inline">{patient.full_name}</dd></div>
              <div><dt className="text-muted inline">Phone: </dt><dd className="inline">{patient.phone}</dd></div>
              <div><dt className="text-muted inline">Gender: </dt><dd className="inline">{patient.gender || "—"}</dd></div>
              <div><dt className="text-muted inline">Date of birth: </dt><dd className="inline">{patient.date_of_birth || "—"}</dd></div>
              <div><dt className="text-muted inline">Address: </dt><dd className="inline">{patient.address || "—"}</dd></div>
              <div><dt className="text-muted inline">Chief complaint: </dt><dd className="inline text-clinical">{patient.chief_complaint || "—"}</dd></div>
            </dl>
          </div>
          <div className="border border-line rounded-xl bg-surface shadow-card p-5">
            <h3 className="text-sm font-medium text-ink mb-3">Insurance & consent</h3>
            <dl className="text-sm space-y-2">
              <div><dt className="text-muted inline">Insurance provider: </dt><dd className="inline">{patient.insurance_provider || "None on file"}</dd></div>
              <div><dt className="text-muted inline">Policy number: </dt><dd className="inline">{patient.insurance_policy_number || "—"}</dd></div>
            </dl>
          </div>
        </div>
      )}

      {tab === "Appointment History" && (
        <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
          {timeline?.appointments?.length === 0 && (
            <p className="px-5 py-4 text-sm text-muted">No appointments yet.</p>
          )}
          {timeline?.appointments?.map((a: any) => (
            <div key={a.id} className="px-5 py-3 flex items-center justify-between text-sm">
              <span className="text-ink">{a.reason || "Appointment"}</span>
              <span className="text-muted text-xs">{new Date(a.start_time).toLocaleString()}</span>
              <StatusBadge status={a.status} />
            </div>
          ))}
        </div>
      )}

      {tab === "Medical Record" && (
        <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Odontogram chartEntries={chart} onToothClick={openToothPanel} />

          <div className="border border-line rounded-xl bg-surface shadow-card p-5">
            <h3 className="text-sm font-medium text-ink mb-3">History & allergies</h3>
            <dl className="text-sm space-y-2 mb-4">
              <div><dt className="text-muted inline">Allergies: </dt><dd className="inline text-accent">{patient.allergies || "None recorded"}</dd></div>
              <div><dt className="text-muted inline">Medications: </dt><dd className="inline">{patient.current_medications || "None recorded"}</dd></div>
              <div><dt className="text-muted inline">Medical history: </dt><dd className="inline">{patient.medical_history || "None recorded"}</dd></div>
            </dl>

            <h3 className="text-sm font-medium text-ink mb-2">Chart entries</h3>
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {chart.length === 0 && <p className="text-xs text-muted">Click a tooth to add an entry.</p>}
              {chart.map((c) => (
                <button
                  key={c.id}
                  onClick={() => openToothPanel(c.tooth_number)}
                  className="w-full flex items-center justify-between text-xs px-3 py-2 rounded-md hover:bg-paper text-left"
                >
                  <span className="text-ink">Tooth {c.tooth_number}</span>
                  <span className="text-muted capitalize">{c.condition.replace("_", " ")}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="border border-line rounded-xl bg-surface shadow-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-medium text-ink">Consultation notes &amp; prescriptions</h3>
            <button
              onClick={() => setShowNoteForm(true)}
              className="text-xs bg-primary text-white px-3 py-1.5 rounded-md hover:bg-primaryDark"
            >
              + New note / Rx
            </button>
          </div>
          {notes.length === 0 && <p className="text-xs text-muted">No consultation notes yet.</p>}
          <div className="space-y-3">
            {notes.map((n) => (
              <div key={n.id} className="border border-line rounded-lg p-3.5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs text-muted">{new Date(n.created_at).toLocaleString()}</span>
                  <button
                    onClick={() => printPrescription(n, patient)}
                    className="text-xs text-primary hover:underline"
                  >
                    Print Rx
                  </button>
                </div>
                <p className="text-sm text-ink whitespace-pre-wrap">{n.note}</p>
                {n.prescription && (
                  <div className="mt-2 pt-2 border-t border-line">
                    <p className="text-[10px] uppercase tracking-wider text-muted mb-0.5">Prescription</p>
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
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted">Multi-visit plans with cost estimates. Accept items, then convert them to an invoice.</p>
            <button
              onClick={() => setShowPlanForm(true)}
              className="text-xs bg-primary text-white px-3 py-1.5 rounded-md hover:bg-primaryDark shrink-0"
            >
              + New plan
            </button>
          </div>

          {plans.length === 0 && (
            <p className="px-5 py-4 text-sm text-muted border border-line rounded-xl bg-surface">No treatment plans yet.</p>
          )}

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
                    {pl.notes && <p className="text-xs text-muted mt-0.5">{pl.notes}</p>}
                  </div>
                  <select
                    value={pl.status}
                    onChange={(e) => setPlanStatus(pl.id, e.target.value)}
                    className="text-xs border border-line rounded-md px-2 py-1 capitalize shrink-0"
                  >
                    {PLAN_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
                  </select>
                </div>

                <div className="divide-y divide-line border-y border-line">
                  {items.length === 0 && <p className="py-2 text-xs text-muted">No items yet.</p>}
                  {items.map((it) => (
                    <div key={it.id} className="py-2 flex items-center gap-3 text-sm">
                      <div className="flex-1">
                        <span className="text-ink">{it.description}</span>
                        {it.tooth_number != null && <span className="text-muted text-xs ml-2">Tooth {it.tooth_number}</span>}
                      </div>
                      <span className="text-ink tabular-nums">{inr(it.cost)}</span>
                      <select
                        value={it.status}
                        onChange={(e) => setItemStatus(it.id, e.target.value)}
                        className="text-xs border border-line rounded-md px-2 py-1 capitalize"
                      >
                        {PLAN_ITEM_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-end gap-2 mt-3">
                  <input
                    placeholder="Add procedure…"
                    value={ni.description}
                    onChange={(e) => setNewItem({ ...newItem, [pl.id]: { ...ni, description: e.target.value } })}
                    className="flex-1 min-w-[140px] border border-line rounded-md px-2 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Tooth"
                    value={ni.tooth_number}
                    onChange={(e) => setNewItem({ ...newItem, [pl.id]: { ...ni, tooth_number: e.target.value } })}
                    className="w-16 border border-line rounded-md px-2 py-1.5 text-xs"
                  />
                  <input
                    placeholder="Cost ₹"
                    type="number"
                    value={ni.cost}
                    onChange={(e) => setNewItem({ ...newItem, [pl.id]: { ...ni, cost: e.target.value } })}
                    className="w-24 border border-line rounded-md px-2 py-1.5 text-xs"
                  />
                  <button onClick={() => addItemToPlan(pl.id)} className="text-xs border border-line rounded-md px-3 py-1.5 hover:bg-paper">Add</button>
                </div>

                <div className="flex items-center justify-between mt-4 pt-3 border-t border-line">
                  <div className="text-sm">
                    <span className="text-muted">Estimate </span>
                    <span className="text-ink font-medium">{inr(estimate)}</span>
                    <span className="text-muted"> · Accepted </span>
                    <span className="text-clinical font-medium">{inr(acceptedTotal)}</span>
                  </div>
                  {pl.invoice_id ? (
                    <span className="text-xs text-success">✓ Invoiced</span>
                  ) : (
                    <button
                      onClick={() => convertPlan(pl.id)}
                      disabled={acceptedTotal <= 0}
                      className="text-xs bg-clinical text-white px-3 py-1.5 rounded-md hover:bg-clinical/90 disabled:opacity-50"
                    >
                      Convert accepted → invoice
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {INTEGRATIONS_ENABLED && tab === "Documents" && (
        <div className="space-y-5">
          <div className="border border-line rounded-xl bg-surface shadow-card p-5 flex flex-wrap items-center gap-3">
            <select
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value)}
              className="border border-line rounded-md px-3 py-2 text-sm capitalize"
            >
              {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <label className={`text-sm bg-primary text-white px-4 py-2 rounded-lg cursor-pointer hover:bg-primaryDark ${uploading ? "opacity-50 pointer-events-none" : ""}`}>
              {uploading ? "Uploading…" : "Upload file / X-ray"}
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadDoc(f);
                  e.target.value = "";
                }}
              />
            </label>
            <p className="text-xs text-muted">Images, PDFs, up to 25 MB. Stored privately.</p>
          </div>

          {documents.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted border border-line rounded-xl bg-surface">No documents uploaded yet.</p>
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

      {tab === "Invoices" && (
        <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
          {timeline?.invoices?.length === 0 && (
            <p className="px-5 py-4 text-sm text-muted">No invoices yet.</p>
          )}
          {timeline?.invoices?.map((i: any) => (
            <div key={i.id} className="px-5 py-3 flex items-center justify-between text-sm">
              <span className="text-ink">{i.invoice_number}</span>
              <span className="text-muted">₹{i.total.toFixed(2)}</span>
              <div className="flex items-center gap-3">
                <button onClick={() => printInvoice(i, patient)} className="text-xs text-primary hover:underline">
                  Print
                </button>
                <StatusBadge status={i.status} />
              </div>
            </div>
          ))}
        </div>
      )}

      <SlideOver
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        title={`Tooth ${selectedTooth}`}
        footer={
          <>
            <button
              onClick={() => setPanelOpen(false)}
              className="flex-1 border border-line rounded-md py-2 text-sm text-ink hover:bg-paper"
            >
              Cancel
            </button>
            <button
              onClick={saveTooth}
              className="flex-1 bg-primary text-white rounded-md py-2 text-sm hover:bg-primaryDark"
            >
              Save
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-sm text-ink/70 mb-1">Condition</label>
            <select
              value={toothForm.condition}
              onChange={(e) => setToothForm({ ...toothForm, condition: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm"
            >
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>{c.replace("_", " ")}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm text-ink/70 mb-1">Notes</label>
            <textarea
              value={toothForm.notes}
              onChange={(e) => setToothForm({ ...toothForm, notes: e.target.value })}
              rows={4}
              className="w-full border border-line rounded-md px-3 py-2 text-sm"
            />
          </div>
        </div>
      </SlideOver>

      <Modal open={showNoteForm} onClose={() => setShowNoteForm(false)} title="New consultation note / prescription" wide>
        <form onSubmit={saveNote} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Clinical note / diagnosis <span className="text-danger">*</span></label>
            <textarea
              required
              autoFocus
              rows={4}
              placeholder="Examination findings, diagnosis, treatment done…"
              value={noteForm.note}
              onChange={(e) => setNoteForm({ ...noteForm, note: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink mb-1">Prescription (Rx)</label>
            <textarea
              rows={5}
              placeholder={"e.g.\n1. Amoxicillin 500mg — 1 tab thrice daily × 5 days\n2. Ibuprofen 400mg — 1 tab twice daily after food × 3 days"}
              value={noteForm.prescription}
              onChange={(e) => setNoteForm({ ...noteForm, prescription: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30 font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={!noteForm.note.trim() || savingNote}
            className="w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-md hover:bg-primaryDark transition-colors disabled:opacity-50"
          >
            {savingNote ? "Saving…" : "Save note"}
          </button>
        </form>
      </Modal>

      <Modal open={showPlanForm} onClose={() => setShowPlanForm(false)} title="New treatment plan" wide>
        <form onSubmit={savePlan} className="space-y-3">
          <input
            required
            autoFocus
            placeholder="Plan title (e.g. Implant + Crown, Upper Left)"
            value={planForm.title}
            onChange={(e) => setPlanForm({ ...planForm, title: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <input
            placeholder="Notes (optional)"
            value={planForm.notes}
            onChange={(e) => setPlanForm({ ...planForm, notes: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
          <p className="text-xs font-medium text-muted uppercase tracking-wider pt-1">Procedures &amp; estimates</p>
          {planForm.items.map((it, idx) => (
            <div key={idx} className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <input
                placeholder="Procedure"
                value={it.description}
                onChange={(e) => setPlanForm({ ...planForm, items: planForm.items.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)) })}
                className="col-span-2 sm:col-span-3 w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
              <input
                placeholder="Tooth"
                value={it.tooth_number}
                onChange={(e) => setPlanForm({ ...planForm, items: planForm.items.map((x, i) => (i === idx ? { ...x, tooth_number: e.target.value } : x)) })}
                className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
              <input
                placeholder="Cost ₹"
                type="number"
                value={it.cost}
                onChange={(e) => setPlanForm({ ...planForm, items: planForm.items.map((x, i) => (i === idx ? { ...x, cost: e.target.value } : x)) })}
                className="col-span-1 sm:col-span-2 w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => setPlanForm({ ...planForm, items: [...planForm.items, { description: "", tooth_number: "", cost: "" }] })}
            className="text-sm text-primary hover:underline"
          >
            + Add procedure
          </button>
          <button
            type="submit"
            disabled={!planForm.title.trim() || savingPlan}
            className="w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-md hover:bg-primaryDark transition-colors disabled:opacity-50"
          >
            {savingPlan ? "Saving…" : "Create plan"}
          </button>
        </form>
      </Modal>
    </div>
  );
}

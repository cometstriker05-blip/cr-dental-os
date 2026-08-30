"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import SlideOver from "@/components/SlideOver";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";
import { AI_ENABLED } from "@/lib/config";
import FeatureDisabled from "@/components/FeatureDisabled";

const PURPOSE_LABELS: Record<string, string> = {
  reminder_24h: "24h Reminder",
  reminder_same_day: "Same-day Reminder",
  reminder_custom: "Custom Reminder",
  reschedule: "Reschedule",
  cancellation_followup: "Cancellation Follow-up",
  no_show_escalation: "No-show Escalation",
  post_procedure_followup: "Post-procedure Follow-up",
  feedback_review_request: "Feedback / Review Request",
  payment_reminder: "Payment Reminder",
  recall_campaign: "Recall Campaign",
};

export default function VoiceCallsPage() {
  const [calls, setCalls] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [filters, setFilters] = useState<{ purpose: string; status: string }>({ purpose: "", status: "" });
  const [selected, setSelected] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPlace, setShowPlace] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [callForm, setCallForm] = useState({ patient_id: "", purpose: "reminder_24h", simulate: true });
  const { toast } = useToast();

  // Simulated calls are written straight to the log as COMPLETED with a scripted
  // transcript — nothing is dialled. Without a marker they are indistinguishable
  // from a real call, so staff can believe a patient was reminded when no phone
  // ever rang. The backend tags them with a "demo-" provider call id.
  const isDemo = (c: any) => typeof c?.provider_call_id === "string" && c.provider_call_id.startsWith("demo-");

  const DemoTag = ({ className = "" }: { className?: string }) => (
    <span
      className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent/15 text-accent border border-accent/30 ${className}`}
      title="Simulated call — no phone was actually dialled"
    >
      Demo
    </span>
  );

  async function loadAll() {
    try {
      const params: Record<string, string> = {};
      if (filters.purpose) params.purpose = filters.purpose;
      if (filters.status) params.status = filters.status;
      const [callList, patientList] = await Promise.all([
        api.listVoiceCalls(params),
        api.listPatients(),
      ]);
      setCalls(callList);
      setPatients(patientList);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.purpose, filters.status]);

  function patientName(id?: string) {
    if (!id) return "—";
    return patients.find((p) => p.id === id)?.full_name || id;
  }

  async function placeCall(e: React.FormEvent) {
    e.preventDefault();
    if (!callForm.patient_id) return;
    setPlacing(true);
    try {
      const call = await api.placeVoiceCall(callForm);
      setShowPlace(false);
      if (call.status === "failed") {
        toast(call.error || "Call could not be placed", "error");
      } else if (callForm.simulate) {
        toast("Demo call logged — no phone was dialled", "success");
      } else {
        toast("AI call is dialing…", "success");
      }
      await loadAll();
      setSelected(call);
    } catch (e: any) {
      toast(e.message || "Could not place call", "error");
    } finally {
      setPlacing(false);
    }
  }

  if (!AI_ENABLED) return <FeatureDisabled name="AI Voice Calls" />;

  return (
    <div>
      <div className="flex items-start justify-between mb-6 gap-4 flex-wrap">
        <div>
          <h2 className="text-4xl md:text-5xl font-serif font-semibold text-ink tracking-tight leading-[1.05]">AI Voice Calls</h2>
          <p className="text-sm text-muted mt-2">Place, track and review AI receptionist calls to patients.</p>
        </div>
        <button
          onClick={() => setShowPlace(true)}
          className="btn-glow bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:-translate-y-px transition-all duration-150 flex items-center gap-2"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
          Place AI call
        </button>
      </div>

      {error && <p className="text-sm text-danger mb-4" role="alert">{error}</p>}

      <div className="flex gap-3 mb-4">
        <select
          value={filters.purpose}
          onChange={(e) => setFilters({ ...filters, purpose: e.target.value })}
          className="border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
        >
          <option value="">All purposes</option>
          {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select
          value={filters.status}
          onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          className="border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
        >
          <option value="">All statuses</option>
          {["queued", "dialing", "in_progress", "completed", "failed", "no_answer", "voicemail", "busy"].map((s) => (
            <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
          ))}
        </select>
      </div>

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {calls.length === 0 && <p className="px-5 py-4 text-sm text-muted">No calls yet.</p>}
        {calls.map((c) => (
          <button
            key={c.id}
            onClick={() => setSelected(c)}
            className="w-full text-left px-5 py-3.5 flex items-center justify-between text-sm hover:bg-paper"
          >
            <div>
              <p className="text-ink font-medium">{patientName(c.patient_id)}</p>
              <p className="text-muted text-xs">
                {PURPOSE_LABELS[c.purpose] || c.purpose} · {new Date(c.created_at).toLocaleString()}
                {c.duration_seconds ? ` · ${c.duration_seconds}s` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {isDemo(c) && <DemoTag />}
              {c.outcome && <StatusBadge status={c.outcome} />}
              <StatusBadge status={c.status} />
            </div>
          </button>
        ))}
      </div>

      <SlideOver open={!!selected} onClose={() => setSelected(null)} title="Call detail">
        {selected && (
          <div className="space-y-4 text-sm">
            {isDemo(selected) && (
              <div className="border border-accent/30 bg-accent/10 rounded-md px-3 py-2.5">
                <p className="text-accent text-xs font-semibold uppercase tracking-wider mb-0.5">Demo call</p>
                <p className="text-ink text-xs">
                  Simulated for demonstration — no phone was dialled and the patient was not
                  contacted. The transcript below is scripted, not a real conversation.
                </p>
              </div>
            )}
            <div>
              <p className="text-muted text-xs mb-1">Patient</p>
              <p className="text-ink">{patientName(selected.patient_id)}</p>
            </div>
            <div className="flex gap-6">
              <div>
                <p className="text-muted text-xs mb-1">Purpose</p>
                <p className="text-ink">{PURPOSE_LABELS[selected.purpose] || selected.purpose}</p>
              </div>
              <div>
                <p className="text-muted text-xs mb-1">Status</p>
                <StatusBadge status={selected.status} />
              </div>
              {selected.outcome && (
                <div>
                  <p className="text-muted text-xs mb-1">Outcome</p>
                  <StatusBadge status={selected.outcome} />
                </div>
              )}
            </div>
            {selected.recording_url && (
              <div>
                <p className="text-muted text-xs mb-1">Recording</p>
                <audio controls src={selected.recording_url} className="w-full" />
              </div>
            )}
            {selected.transcript && (
              <div>
                <p className="text-muted text-xs mb-1">Transcript</p>
                <p className="text-ink whitespace-pre-wrap border border-line rounded-md p-3 bg-paper text-xs">
                  {selected.transcript}
                </p>
              </div>
            )}
            {selected.error && (
              <div>
                <p className="text-muted text-xs mb-1">Error</p>
                <p className="text-danger text-xs">{selected.error}</p>
              </div>
            )}
          </div>
        )}
      </SlideOver>

      <Modal open={showPlace} onClose={() => setShowPlace(false)} title="Place an AI voice call">
        <form onSubmit={placeCall} className="space-y-4">
          <div>
            <label htmlFor="vc-patient" className="block text-xs font-medium text-ink mb-1">Patient <span className="text-danger">*</span></label>
            <select
              id="vc-patient"
              required
              value={callForm.patient_id}
              onChange={(e) => setCallForm({ ...callForm, patient_id: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">Select patient…</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name} · {p.phone}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="vc-purpose" className="block text-xs font-medium text-ink mb-1">Call purpose</label>
            <select
              id="vc-purpose"
              value={callForm.purpose}
              onChange={(e) => setCallForm({ ...callForm, purpose: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <label className="flex items-start gap-2.5 text-sm cursor-pointer select-none rounded-lg border border-line bg-paper px-3 py-2.5">
            <input
              type="checkbox"
              checked={callForm.simulate}
              onChange={(e) => setCallForm({ ...callForm, simulate: e.target.checked })}
              className="accent-primary mt-0.5"
            />
            <span>
              <span className="text-ink font-medium">Demo mode</span>
              <span className="block text-xs text-muted">Simulate the call with a realistic transcript — no Vapi telephony needed. Uncheck to place a real call (requires Vapi configured in Settings).</span>
            </span>
          </label>
          <button
            type="submit"
            disabled={!callForm.patient_id || placing}
            className="btn-glow w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-md hover:bg-primaryDark transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {placing ? "Placing…" : callForm.simulate ? "Run demo call" : "Place live call"}
          </button>
        </form>
      </Modal>
    </div>
  );
}

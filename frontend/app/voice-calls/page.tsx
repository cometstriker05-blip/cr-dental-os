"use client";

import { useEffect, useState } from "react";
import { PhoneCall } from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import SlideOver from "@/components/SlideOver";
import Modal from "@/components/Modal";
import PatientPicker, { type PickedPatient } from "@/components/PatientPicker";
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
  const [callPatient, setCallPatient] = useState<PickedPatient | null>(null);
  const [filters, setFilters] = useState<{ purpose: string; status: string }>({ purpose: "", status: "" });
  const [selected, setSelected] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPlace, setShowPlace] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [callForm, setCallForm] = useState({ purpose: "reminder_24h", simulate: true });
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
      setCalls(await api.listVoiceCalls(params));
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.purpose, filters.status]);

  const patientName = (call: any) => call?.patient_name || "—";

  async function placeCall(e: React.FormEvent) {
    e.preventDefault();
    if (!callPatient) return;
    setPlacing(true);
    try {
      const call = await api.placeVoiceCall({ ...callForm, patient_id: callPatient.id });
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
      <PageHeader
        eyebrow="Front desk"
        title="AI calls"
        description="Reminders, follow-ups and recalls placed by the AI receptionist — with transcripts."
        actions={<Button onClick={() => setShowPlace(true)}><PhoneCall size={16} /> Place a call</Button>}
      />

      {error && <p className="text-sm text-danger mb-4" role="alert">{error}</p>}

      <div className="flex flex-wrap gap-2 mb-4">
        <select
          value={filters.purpose}
          onChange={(e) => setFilters({ ...filters, purpose: e.target.value })}
          aria-label="Purpose"
          className="border border-line rounded-lg px-3 h-9 text-sm bg-surface text-ink"
        >
          <option value="">All purposes</option>
          {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select
          value={filters.status}
          onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          aria-label="Status"
          className="border border-line rounded-lg px-3 h-9 text-sm bg-surface text-ink"
        >
          <option value="">All statuses</option>
          {["queued", "dialing", "in_progress", "completed", "failed", "no_answer", "voicemail", "busy"].map((s) => (
            <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ")}</option>
          ))}
        </select>
      </div>

      <div className="border border-line rounded-xl bg-surface divide-y divide-line">
        {calls.length === 0 && (
          <EmptyState icon={PhoneCall} title={filters.purpose || filters.status ? "No calls match these filters" : "No calls yet"}>
            Place a demo call to hear how the AI receptionist confirms appointments, chases no-shows and runs recalls.
          </EmptyState>
        )}
        {calls.map((c) => (
          <button
            key={c.id}
            onClick={() => setSelected(c)}
            className="w-full text-left px-5 py-3.5 flex items-center justify-between text-sm hover:bg-paper"
          >
            <div>
              <p className="text-ink font-medium">{patientName(c)}</p>
              <p className="text-muted text-xs">
                {PURPOSE_LABELS[c.purpose] || c.purpose} · {formatDateTime(c.created_at)}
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
              <p className="text-ink">{patientName(selected)}</p>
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
            <p className="block text-xs font-medium text-ink mb-1">Patient <span className="text-danger">*</span></p>
            <PatientPicker value={callPatient} onChange={setCallPatient} allowCreate={false} />
          </div>
          <div>
            <label htmlFor="vc-purpose" className="block text-xs font-medium text-ink mb-1">Call purpose</label>
            <select
              id="vc-purpose"
              value={callForm.purpose}
              onChange={(e) => setCallForm({ ...callForm, purpose: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-clinical/30"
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
          <Button type="submit" className="w-full" disabled={!callPatient || placing}>
            {placing ? "Placing…" : callForm.simulate ? "Run demo call" : "Place live call"}
          </Button>
        </form>
      </Modal>
    </div>
  );
}

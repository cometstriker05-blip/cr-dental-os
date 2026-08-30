"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";
import { INTEGRATIONS_ENABLED } from "@/lib/config";
import FeatureDisabled from "@/components/FeatureDisabled";

export default function RecallsPage() {
  const [due, setDue] = useState<any[]>([]);
  const [months, setMonths] = useState(6);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const { toast } = useToast();

  async function load() {
    try {
      setDue(await api.recallDue(months));
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [months]);

  async function sendRecall(patientId: string, channel: string) {
    setSending(patientId + channel);
    try {
      const log = await api.sendRecall(patientId, channel);
      if (log.status === "sent") toast(`Recall sent via ${channel}`, "success");
      else toast(log.error || `Could not send ${channel} recall`, "error");
    } catch (e: any) {
      toast(e.message || "Could not send recall", "error");
    } finally {
      setSending(null);
    }
  }

  if (!INTEGRATIONS_ENABLED) return <FeatureDisabled name="Recall Due" />;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Recall Due</h2>
          <p className="text-sm text-muted">Patients whose last visit was over {months} months ago — due for a check-up.</p>
        </div>
        <select
          value={months}
          onChange={(e) => setMonths(Number(e.target.value))}
          className="text-sm border border-line rounded-lg px-3 py-2"
        >
          {[3, 6, 9, 12].map((m) => <option key={m} value={m}>Over {m} months</option>)}
        </select>
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {due.length === 0 && <p className="px-5 py-4 text-sm text-muted">No patients are due for recall right now.</p>}
        {due.map((p) => (
          <div key={p.patient_id} className="px-5 py-3.5 flex items-center gap-4 text-sm">
            <div className="flex-1 min-w-0">
              <Link href={`/patients/${p.patient_id}`} className="text-ink font-medium hover:underline">
                {p.full_name}
              </Link>
              <p className="text-muted text-xs">
                {p.phone || "No phone"}
                {p.last_visit ? ` · last visit ${new Date(p.last_visit).toLocaleDateString()}` : ""}
              </p>
            </div>
            <button
              disabled={!p.phone || sending === p.patient_id + "whatsapp"}
              onClick={() => sendRecall(p.patient_id, "whatsapp")}
              className="text-xs border border-line rounded-md px-3 py-1.5 hover:bg-paper disabled:opacity-50"
            >
              WhatsApp
            </button>
            <button
              disabled={!p.phone || sending === p.patient_id + "sms"}
              onClick={() => sendRecall(p.patient_id, "sms")}
              className="text-xs border border-line rounded-md px-3 py-1.5 hover:bg-paper disabled:opacity-50"
            >
              SMS
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

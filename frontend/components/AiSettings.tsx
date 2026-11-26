"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";

type Section = (p: { title: string; blurb?: React.ReactNode; children: React.ReactNode }) => JSX.Element;

const FEATURE_LABELS: Record<string, string> = {
  assistant: "Assistant", diary: "Handwritten diary", scan: "Case-sheet scans", brief: "Morning brief", test: "Connection tests",
};

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-9 h-5 rounded-full transition-colors disabled:opacity-45 ${checked ? "bg-clinical" : "bg-ink/[0.15]"}`}>
      <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${checked ? "translate-x-4" : ""}`} />
    </button>
  );
}

function when(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export default function AiSettings({ Section }: { Section: Section }) {
  const { toast } = useToast();
  const [data, setData] = useState<any>(null);
  const [auto, setAuto] = useState<any>(null);
  const [limit, setLimit] = useState("");
  const [assistantName, setAssistantName] = useState("");
  const [recipients, setRecipients] = useState("");
  const [test, setTest] = useState<{ success: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  async function load() {
    try {
      const [s, a] = await Promise.all([api.aiSettings(), api.autopilot()]);
      setData(s);
      setAuto(a);
      setLimit(String(s.monthly_budget_usd ?? ""));
      setRecipients(s.brief_recipients || "");
      setAssistantName(s.assistant_name || "Nova");
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(patch: Record<string, any>, quiet = false) {
    try {
      const s = await api.saveAiSettings(patch);
      setData(s);
      if (!quiet) toast("AI settings saved", "success");
      setAuto(await api.autopilot());
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  async function runTest() {
    setTesting(true);
    setTest(null);
    try { setTest(await api.testAi()); } catch (e: any) { setTest({ success: false, message: e.message }); }
    finally { setTesting(false); }
  }

  async function runNow(key: string) {
    setRunning(key);
    try {
      const res = await api.runAutopilot(key);
      const r = res[key];
      toast(r ? r.summary : "Nothing to do.", r && !r.ok ? "error" : "success");
      setAuto(await api.autopilot());
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setRunning(null);
    }
  }

  if (!data || !auto) {
    return <Section title="AI"><p className="text-sm text-muted">Loading…</p></Section>;
  }

  const st = data.status;
  const statusText = !st.configured
    ? "Not connected. Connect Google Cloud (Vertex AI) to switch on the assistant and autopilot."
    : st.provider === "vertex"
      ? `Google Cloud (Vertex AI)${st.india_only ? ", processed in Mumbai, India" : st.region ? `, ${st.region}` : ""}. Data sent to it isn't used to train Google's models.`
      : "The free Gemini key. Google may use what's sent to improve its models, so use made-up patients only until Google Cloud is connected.";
  const used = data.usage.month_cost_usd as number;
  const cap = data.monthly_budget_usd as number;
  const enabled = auto.automations.filter((a: any) => a.enabled).length;

  return (
    <>
      <Section title="AI" blurb="The assistant (Ctrl+J), the handwritten diary and the morning brief use Google's Gemini. Nothing is sent until someone uses a feature.">
        <div className="space-y-5 max-w-2xl">
          <div className="border border-line rounded-lg p-4">
            <p className="text-[13px] text-ink">{statusText}</p>
            <div className="mt-3 flex items-center gap-3 flex-wrap">
              <button onClick={runTest} disabled={testing || !st.configured}
                className="text-[13px] font-medium border border-line px-3 h-8 rounded-md hover:bg-paper disabled:opacity-45">
                {testing ? "Testing…" : "Test connection"}
              </button>
              {test && <span className={`text-xs ${test.success ? "text-clinical" : "text-danger"}`}>{test.message}</span>}
            </div>
          </div>

          <div className="border border-line rounded-lg p-4 space-y-3">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <p className="text-[13px] text-ink">
                This month: <span className="font-semibold tabular-nums">${used.toFixed(2)}</span>
                {cap > 0 && <span className="text-muted"> of ${cap.toFixed(2)} limit</span>}
                <span className="text-muted"> · {data.usage.month_calls} requests</span>
              </p>
            </div>
            {cap > 0 && (
              <div className="h-1.5 rounded-full bg-ink/[0.07] overflow-hidden" aria-hidden>
                <div className={`h-full ${used / cap > 0.9 ? "bg-danger" : "bg-clinical"}`} style={{ width: `${Math.min(100, (used / cap) * 100)}%` }} />
              </div>
            )}
            {data.usage.by_feature.length > 0 && (
              <ul className="text-xs text-muted space-y-0.5">
                {data.usage.by_feature.map((f: any) => (
                  <li key={f.feature} className="flex justify-between tabular-nums">
                    <span>{FEATURE_LABELS[f.feature] || f.feature}</span><span>{f.calls} · ${f.cost_usd.toFixed(3)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2 pt-1">
              <label htmlFor="ai-limit" className="text-[13px] text-muted">Monthly limit (US$)</label>
              <input id="ai-limit" type="number" min={0} step={1} value={limit} onChange={(e) => setLimit(e.target.value)}
                className="w-24 border border-line rounded-md px-2.5 h-8 text-[13px] bg-surface text-ink tabular-nums" />
              <button onClick={() => save({ monthly_budget_usd: Number(limit) || 0 })}
                className="text-[13px] font-medium border border-line px-3 h-8 rounded-md hover:bg-paper">Save</button>
            </div>
            <p className="text-xs text-muted">AI features pause for the rest of the month when the limit is reached. 0 means no limit. Costs are estimates from Google's list prices.</p>
          </div>

          <div className="flex items-start gap-3">
            <Switch checked={data.assistant_enabled} onChange={(v) => save({ assistant_enabled: v })} label="Assistant" />
            <div>
              <p className="text-[13px] font-medium text-ink">Assistant</p>
              <p className="text-xs text-muted">Staff can ask questions and give instructions in English or Tamil, typed or spoken. It only does what each person's role allows, and every change needs their confirmation.</p>
            </div>
          </div>

          <div>
            <label htmlFor="ai-name" className="block text-[13px] text-muted mb-1">Assistant&apos;s name (the wake word)</label>
            <div className="flex gap-2">
              <input id="ai-name" value={assistantName} maxLength={20} onChange={(e) => setAssistantName(e.target.value)}
                className="w-48 border border-line rounded-md px-3 h-8 text-[13px] bg-surface text-ink" />
              <button onClick={() => save({ assistant_name: assistantName.trim() })}
                className="text-[13px] font-medium border border-line px-3 h-8 rounded-md hover:bg-paper">Save</button>
            </div>
            <p className="text-xs text-muted mt-1">Staff say this name to wake the assistant. Two or three syllables that don&apos;t sound like everyday words work best (Nova, Aria, Zara).</p>
          </div>
        </div>
      </Section>

      <Section title="Autopilot" blurb={`Work Dental OS does by itself each morning around 7 am. Each item is off until you switch it on. ${enabled ? `${enabled} on.` : ""}`}>
        <div className="space-y-4 max-w-2xl">
          {!st.configured && <p className="text-xs text-warning">The morning brief needs AI connected; reminders and recalls also need email set up under Connected services.</p>}
          <ul className="border border-line rounded-lg divide-y divide-line">
            {auto.automations.map((a: any) => (
              <li key={a.key} className="flex items-start gap-3 p-4">
                <Switch checked={a.enabled} label={a.label}
                  onChange={(v) => save({ autopilot: { ...Object.fromEntries(auto.automations.map((x: any) => [x.key, x.enabled])), [a.key]: v } }, true)} />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-medium text-ink">{a.label}</p>
                  <p className="text-xs text-muted mt-0.5">{a.description}</p>
                </div>
                <button onClick={() => runNow(a.key)} disabled={running !== null}
                  className="shrink-0 text-xs font-medium text-clinical hover:underline disabled:opacity-45">
                  {running === a.key ? "Running…" : "Run now"}
                </button>
              </li>
            ))}
          </ul>

          <div>
            <label htmlFor="brief-to" className="block text-[13px] text-muted mb-1">Send the morning brief to</label>
            <div className="flex gap-2">
              <input id="brief-to" value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="All admins (or list emails, separated by commas)"
                className="flex-1 border border-line rounded-md px-3 h-8 text-[13px] bg-surface text-ink" />
              <button onClick={() => save({ brief_recipients: recipients.trim() || null })}
                className="text-[13px] font-medium border border-line px-3 h-8 rounded-md hover:bg-paper">Save</button>
            </div>
          </div>

          <div>
            <p className="text-[13px] font-medium text-ink mb-2">Recent activity</p>
            {auto.events.length === 0 ? (
              <p className="text-xs text-muted">Nothing yet. Activity shows here after the first run.</p>
            ) : (
              <ul className="space-y-1.5">
                {auto.events.slice(0, 12).map((e: any, i: number) => (
                  <li key={i} className="text-xs flex gap-3">
                    <span className="text-faint tabular-nums shrink-0 w-[118px] whitespace-nowrap">{when(e.created_at)}</span>
                    <span className={e.ok ? "text-ink" : "text-danger"}>{e.summary}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>
    </>
  );
}

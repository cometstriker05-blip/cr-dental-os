"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Template = { sid: string; name: string; language?: string; body: string; variables: string[]; whatsapp_status?: string };
type Purpose = { label: string; fields: Record<string, string> };
type Choice = { sid: string; variables: Record<string, string> };
type Draft = { sid: string; variables: Record<string, string>; keys: string[]; body: string; manual: boolean; note?: string | null };

const PASTE = "__paste__";

// WhatsApp lets a clinic message a patient who hasn't written in the last 24
// hours only with a template Meta approved. Each message type picks one here
// and says which detail fills each {{1}}, {{2}}…
export default function WhatsAppTemplates() {
  const [purposes, setPurposes] = useState<Record<string, Purpose>>({});
  const [available, setAvailable] = useState<Template[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.whatsappTemplates().then((data) => {
      setPurposes(data.purposes);
      setAvailable(data.available || []);
      setLoadError(data.error);
      const next: Record<string, Draft> = {};
      for (const key of Object.keys(data.purposes)) {
        const chosen: Choice | undefined = data.chosen[key];
        const tpl = chosen && (data.available || []).find((t: Template) => t.sid === chosen.sid);
        next[key] = chosen
          ? { sid: chosen.sid, variables: chosen.variables, keys: tpl?.variables?.length ? tpl.variables : Object.keys(chosen.variables), body: tpl?.body || "", manual: !tpl }
          : { sid: "", variables: {}, keys: [], body: "", manual: false };
      }
      setDrafts(next);
    }).catch((e) => setLoadError(e.message));
  }, []);

  function guessVariables(purpose: string, keys: string[], current: Record<string, string> = {}) {
    const fields = Object.keys(purposes[purpose]?.fields || {});
    return Object.fromEntries(keys.map((k, i) => [k, current[k] || fields[Math.min(i, fields.length - 1)]]));
  }

  function update(purpose: string, patch: Partial<Draft>) {
    setDrafts((d) => ({ ...d, [purpose]: { ...d[purpose], ...patch } }));
    setMessage(null);
  }

  function pick(purpose: string, value: string) {
    if (value === PASTE) return update(purpose, { sid: "", keys: [], body: "", variables: {}, manual: true, note: null });
    const tpl = available.find((t) => t.sid === value);
    if (!tpl) return update(purpose, { sid: "", keys: [], body: "", variables: {}, manual: false, note: null });
    update(purpose, { sid: tpl.sid, keys: tpl.variables, body: tpl.body, variables: guessVariables(purpose, tpl.variables), manual: false, note: null });
  }

  async function lookUp(purpose: string) {
    const sid = drafts[purpose].sid.trim();
    if (!sid) return;
    try {
      const data = await api.whatsappTemplates(sid);
      const tpl: Template | undefined = data.available?.[0];
      if (tpl) update(purpose, { keys: tpl.variables, body: tpl.body, variables: guessVariables(purpose, tpl.variables), note: null });
      else update(purpose, { note: data.error, keys: drafts[purpose].keys.length ? drafts[purpose].keys : ["1"] });
    } catch (e: any) {
      update(purpose, { note: e.message });
    }
  }

  function setVariableCount(purpose: string, n: number) {
    const keys = Array.from({ length: Math.max(0, Math.min(9, n)) }, (_, i) => String(i + 1));
    update(purpose, { keys, variables: guessVariables(purpose, keys, drafts[purpose].variables) });
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const payload = Object.fromEntries(Object.entries(drafts).map(([purpose, d]) => [
        purpose,
        d.sid.trim() ? { sid: d.sid.trim(), variables: Object.fromEntries(d.keys.map((k) => [k, d.variables[k]])) } : null,
      ]));
      await api.saveWhatsappTemplates(payload);
      setMessage({ ok: true, text: "Saved. Use “Send test” above to see the appointment reminder on your phone." });
    } catch (e: any) {
      setMessage({ ok: false, text: e.message });
    } finally {
      setSaving(false);
    }
  }

  const preview = (d: Draft, purpose: string) =>
    d.body.replace(/\{\{(\d+)\}\}/g, (_, k) => `[${purposes[purpose]?.fields[d.variables[k]] || `{{${k}}}`}]`);

  return (
    <div className="border border-line rounded-lg bg-surface p-5 mt-4">
      <h3 className="text-base font-medium text-ink mb-1">Message templates</h3>
      <p className="text-xs text-muted mb-4">
        WhatsApp only lets the clinic message a patient who hasn&apos;t written in the last 24 hours with a template Meta has approved.
        Choose one for each reminder; until you do, reminders go as plain text, which only reaches patients who messaged recently.
      </p>
      {loadError && <p className="text-xs text-warning mb-3">{loadError}</p>}

      <div className="space-y-5">
        {Object.entries(purposes).map(([purpose, info]) => {
          const d = drafts[purpose];
          if (!d) return null;
          const selectValue = d.manual ? PASTE : d.sid;
          return (
            <div key={purpose} className="space-y-2">
              <label htmlFor={`wa-${purpose}`} className="block text-xs text-ink/70">{info.label}</label>
              <select id={`wa-${purpose}`} value={selectValue} onChange={(e) => pick(purpose, e.target.value)} className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink">
                <option value="">Plain text (no template)</option>
                {available.map((t) => (
                  <option key={t.sid} value={t.sid}>
                    {t.name}{t.whatsapp_status && t.whatsapp_status !== "approved" ? ` (${t.whatsapp_status})` : ""}
                  </option>
                ))}
                <option value={PASTE}>Paste a template ID…</option>
              </select>

              {d.manual && (
                <div className="flex gap-2">
                  <input value={d.sid} onChange={(e) => update(purpose, { sid: e.target.value })} placeholder="HX…" className="flex-1 border border-line rounded-md px-3 h-8 text-[13px] bg-surface text-ink font-mono" />
                  <button type="button" onClick={() => lookUp(purpose)} className="text-[13px] font-medium border border-line px-3 h-8 rounded-md hover:bg-paper">Look up</button>
                </div>
              )}
              {d.note && (
                <div className="text-xs text-muted space-y-1">
                  <p>{d.note}</p>
                  <label className="flex items-center gap-2">
                    Variables in this template
                    <input type="number" min={0} max={9} value={d.keys.length} onChange={(e) => setVariableCount(purpose, Number(e.target.value))} className="w-14 border border-line rounded-md px-2 h-7 bg-surface text-ink" />
                  </label>
                </div>
              )}

              {d.body && <p className="text-[13px] text-ink bg-paper/60 border border-line rounded-md px-3 py-2">{preview(d, purpose)}</p>}

              {d.sid && d.keys.length > 0 && (
                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center">
                  {d.keys.map((k) => (
                    <div key={k} className="contents">
                      <span className="text-xs font-mono text-muted">{`{{${k}}}`}</span>
                      <select value={d.variables[k] || ""} onChange={(e) => update(purpose, { variables: { ...d.variables, [k]: e.target.value } })} className="border border-line rounded-md px-2 h-8 text-[13px] bg-surface text-ink">
                        {Object.entries(info.fields).map(([field, label]) => <option key={field} value={field}>{label}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button onClick={save} disabled={saving} className="shrink-0 whitespace-nowrap bg-primary text-onPrimary text-sm font-medium px-3 h-8 rounded-md hover:bg-primaryDark disabled:opacity-50">
          {saving ? "Saving…" : "Save templates"}
        </button>
        {message && <span className={`text-xs ${message.ok ? "text-clinical" : "text-danger"}`}>{message.text}</span>}
      </div>
    </div>
  );
}

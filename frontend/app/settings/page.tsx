"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { setClinic } from "@/lib/clinic";
import PageHeader from "@/components/PageHeader";
import WhatsAppTemplates from "@/components/WhatsAppTemplates";
import AiSettings from "@/components/AiSettings";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";

type ProfileField = { key: string; label: string; hint?: string; wide?: boolean; multiline?: boolean; placeholder?: string };

// Grouped the way the clinic thinks about them: what's printed at the top of a
// page, how patients reach them, and what goes on bills and prescriptions.
const PROFILE_GROUPS: { title: string; blurb: string; fields: ProfileField[] }[] = [
  {
    title: "Letterhead",
    blurb: "Printed at the top of invoices, receipts, prescriptions and day sheets.",
    fields: [
      { key: "clinic_name", label: "Clinic name" },
      { key: "lead_doctor", label: "Lead doctor", placeholder: "Dr. C. Vijai Krishnan, MDS" },
      { key: "tagline", label: "Speciality line", wide: true },
    ],
  },
  {
    title: "Contact",
    blurb: "Shown on printouts and used in reminder messages to patients.",
    fields: [
      { key: "address", label: "Address", wide: true },
      { key: "phone", label: "Phone" },
      { key: "email", label: "Email" },
      { key: "website", label: "Website" },
      { key: "working_hours", label: "Working hours", placeholder: "Mon\u2013Sat 10am\u20131pm, 5pm\u20139pm" },
    ],
  },
  {
    title: "Bills & prescriptions",
    blurb: "GSTIN prints on invoices only when set. Each doctor's registration number comes from their staff profile.",
    fields: [
      { key: "gstin", label: "GSTIN" },
      { key: "invoice_footer", label: "Invoice footer", wide: true, multiline: true, placeholder: "Payment terms or a thank-you line" },
      { key: "prescription_footer", label: "Advice on prescriptions", wide: true, multiline: true, placeholder: "General post-treatment instructions" },
    ],
  },
];
const PROFILE_FIELDS = PROFILE_GROUPS.flatMap((g) => g.fields);

/** Settings row: what it is on the left, the controls on the right. */
function SettingsSection({ title, blurb, children }: { title: string; blurb?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid md:grid-cols-[15rem_1fr] gap-x-10 gap-y-4 py-8 border-t border-line first:border-t-0 first:pt-0">
      <div>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {blurb && <p className="text-[13px] text-muted mt-1 leading-5">{blurb}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function FeeScheduleSection({ canEdit }: { canEdit: boolean }) {
  const { toast } = useToast();
  const [rows, setRows] = useState<{ name: string; price: string }[] | null>(null);
  const [saving, setSaving] = useState(false);
  const COMMON = ["Consultation", "Scaling & polishing", "Filling", "Root canal", "Extraction", "Crown / bridge", "Implant", "Denture", "Braces / aligners", "IOPA X-ray", "OPG X-ray"];

  useEffect(() => {
    api.getClinicProfile().then((p) => setRows((p.fee_schedule || []).map((f: any) => ({ name: f.name, price: String(f.price) })))).catch(() => setRows([]));
  }, []);

  async function save() {
    if (!rows) return;
    setSaving(true);
    try {
      const fee_schedule = rows.filter((r) => r.name.trim() && r.price !== "").map((r) => ({ name: r.name.trim(), price: Number(r.price) || 0 }));
      const saved = await api.saveClinicProfile({ fee_schedule });
      setClinic(saved);
      setRows((saved.fee_schedule || []).map((f: any) => ({ name: f.name, price: String(f.price) })));
      toast("Fees saved. New invoices use them straight away", "success");
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  }

  const field = "border rounded-md px-3 h-9 text-sm bg-surface text-ink disabled:opacity-60";
  return (
    <SettingsSection title="Fees" blurb="Your usual price for each treatment. Choosing one on an invoice or a treatment plan fills the price in; it can still be changed.">
      {rows === null ? <div className="skeleton h-24 rounded-lg max-w-2xl" /> : (
        <div className="max-w-2xl">
          {rows.length === 0 && (
            <div className="border border-dashed border-line rounded-lg px-4 py-6 text-center">
              <p className="text-sm text-muted">No fees yet.</p>
              {canEdit && (
                <Button variant="outline" size="sm" className="mt-3"
                  onClick={() => setRows(COMMON.map((name) => ({ name, price: "" })))}>Start with common treatments</Button>
              )}
            </div>
          )}
          {rows.length > 0 && (
            <div className="border border-line rounded-lg divide-y divide-line">
              <div className="grid grid-cols-[1fr_9rem_2rem] gap-2 px-3 h-8 items-center text-xs font-medium text-muted bg-paper/50 rounded-t-lg">
                <span>Treatment</span><span>Price (₹)</span><span />
              </div>
              {rows.map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_9rem_2rem] gap-2 px-3 py-1.5 items-center">
                  <input aria-label="Treatment" value={r.name} disabled={!canEdit} placeholder="Treatment name"
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className={`${field} border-transparent hover:border-line`} />
                  <input aria-label="Price" type="number" min={0} step="1" value={r.price} disabled={!canEdit} placeholder="0"
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} className={`${field} tabular-nums text-right`} />
                  {canEdit && (
                    <button type="button" aria-label={`Remove ${r.name || "row"}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-faint hover:text-danger hover:bg-danger/[0.06]">×</button>
                  )}
                </div>
              ))}
            </div>
          )}
          {canEdit && (
            <div className="flex items-center gap-3 mt-3">
              <Button variant="outline" size="sm" onClick={() => setRows([...(rows || []), { name: "", price: "" }])}>Add treatment</Button>
              <Button size="sm" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save fees"}</Button>
            </div>
          )}
        </div>
      )}
    </SettingsSection>
  );
}

function ClinicProfileCard({ canEdit }: { canEdit: boolean }) {
  const { toast } = useToast();
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getClinicProfile().then((p) => {
      const f: Record<string, string> = {};
      PROFILE_FIELDS.forEach(({ key }) => { f[key] = p[key] ?? ""; });
      setForm(f);
    }).catch(() => {});
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, string | null> = {};
      Object.entries(form).forEach(([k, v]) => { payload[k] = v.trim() || null; });
      const saved = await api.saveClinicProfile(payload);
      setClinic(saved);
      toast("Clinic profile saved. Printouts use it right away", "success");
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  }

  const field = "w-full border rounded-md px-3 text-sm bg-surface text-ink disabled:opacity-60";
  return (
    <form onSubmit={save}>
      {PROFILE_GROUPS.map((g) => (
        <SettingsSection key={g.title} title={g.title} blurb={g.blurb}>
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-4 max-w-2xl">
            {g.fields.map((f) => (
              <div key={f.key} className={f.wide ? "sm:col-span-2" : ""}>
                <Label htmlFor={`cp-${f.key}`}>{f.label}</Label>
                {f.multiline ? (
                  <textarea id={`cp-${f.key}`} rows={2} disabled={!canEdit} value={form[f.key] || ""} placeholder={f.placeholder}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className={`${field} py-2`} />
                ) : (
                  <input id={`cp-${f.key}`} disabled={!canEdit} required={f.key === "clinic_name"} value={form[f.key] || ""} placeholder={f.placeholder}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className={`${field} h-9`} />
                )}
                {f.hint && <p className="text-xs text-muted mt-1">{f.hint}</p>}
              </div>
            ))}
          </div>
          {g.title === "Bills & prescriptions" && (
            canEdit ? (
              <Button type="submit" className="mt-6" disabled={saving}>{saving ? "Saving\u2026" : "Save changes"}</Button>
            ) : (
              <p className="text-[13px] text-muted mt-6">Only admins can change these details.</p>
            )
          )}
        </SettingsSection>
      ))}
    </form>
  );
}


const PROVIDER_LABELS: Record<string, string> = {
  smtp: "Email (SMTP)",
  twilio_sms: "SMS (Twilio)",
  twilio_whatsapp: "WhatsApp (Twilio)",
  razorpay: "Payments (Razorpay)",
  anthropic: "Handwriting & Scanning (Anthropic)",
  gemini: "Handwriting & scanning (Google Gemini, free tier)",
  voice_ai: "AI Voice Receptionist (Vapi)",
};

const LANGUAGE_OPTIONS = [
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "kn", label: "Kannada" },
  { code: "ml", label: "Malayalam" },
];

const FIELD_LABELS: Record<string, string> = {
  host: "SMTP Host",
  port: "Port",
  user: "Username",
  password: "Password / App Password",
  from_address: "From address",
  account_sid: "Account SID",
  auth_token: "Auth Token",
  from_number: "From number (e.g. +1415XXXXXXX)",
  key_id: "Key ID",
  key_secret: "Key Secret",
  api_key: "API Key",
};

const SECRET_FIELDS = new Set(["password", "auth_token", "key_secret", "api_key"]);

// Providers that validate via a read-only API check rather than sending a
// real message/call to a recipient (no test_recipient input needed).
// Services that are checked by calling them, not by messaging someone.
const NO_RECIPIENT_PROVIDERS = new Set(["anthropic", "gemini", "voice_ai"]);

function ProviderCard({
  provider,
  fields,
  configured,
  onSaved,
}: {
  provider: string;
  fields: string[];
  configured: any | undefined;
  onSaved: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testRecipient, setTestRecipient] = useState("");
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await api.saveIntegration(provider, form);
      setExpanded(false);
      setForm({});
      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle() {
    await api.toggleIntegration(provider);
    onSaved();
  }

  async function handleDelete() {
    await api.deleteIntegration(provider);
    onSaved();
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await api.testIntegration(provider, testRecipient);
      setTestResult(result);
    } catch (err: any) {
      setTestResult({ success: false, message: err.message });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="border border-line rounded-lg bg-surface px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-ink">{PROVIDER_LABELS[provider] || provider}</h3>
          {configured ? (
            <p className="text-[13px] text-muted mt-0.5">
              {configured.is_active ? <span className="text-success">Connected</span> : <span className="text-muted">Turned off</span>}
              {` \u00b7 updated ${new Date(configured.updated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`}
            </p>
          ) : (
            <p className="text-[13px] text-faint mt-0.5">Not connected</p>
          )}
        </div>
        <div className="flex gap-2">
          {configured && (
            <>
              <Button variant="ghost" size="sm" onClick={handleToggle}>{configured.is_active ? "Turn off" : "Turn on"}</Button>
              <Button variant="ghost" size="sm" className="hover:text-danger" onClick={handleDelete}>Remove</Button>
            </>
          )}
          <Button variant="outline" size="sm" onClick={() => setExpanded((s) => !s)}>
            {expanded ? "Close" : configured ? "Edit" : "Connect"}
          </Button>
        </div>
      </div>

      {expanded && (
        <form onSubmit={handleSave} className="mt-4 pt-4 border-t border-line space-y-3">
          {fields.map((field) => (
            <div key={field}>
              <Label>{FIELD_LABELS[field] || field}</Label>
              <input
                required
                type={SECRET_FIELDS.has(field) ? "password" : "text"}
                value={form[field] || ""}
                onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                className="w-full border rounded-md px-3 h-9 text-sm bg-surface text-ink"
              />
            </div>
          ))}
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={saving}>{saving ? "Saving\u2026" : "Save"}</Button>
        </form>
      )}

      {configured && (
        <div className="mt-4 pt-4 border-t border-line">
          <p className="text-[13px] text-muted mb-2">
            {NO_RECIPIENT_PROVIDERS.has(provider) ? "Confirm the API key works:" : "Send a real test message to confirm this works:"}
          </p>
          <div className="flex gap-2">
            {!NO_RECIPIENT_PROVIDERS.has(provider) && (
              <input
                placeholder={provider === "smtp" ? "test@email.com" : "+91XXXXXXXXXX"}
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                className="flex-1 border rounded-md px-3 h-8 text-[13px] bg-surface text-ink"
              />
            )}
            <button
              onClick={handleTest}
              disabled={testing || (!NO_RECIPIENT_PROVIDERS.has(provider) && !testRecipient)}
              className="text-[13px] font-medium bg-primary text-onPrimary px-3 h-8 rounded-md hover:bg-primaryDark disabled:opacity-50"
            >
              {testing ? "Testing…" : NO_RECIPIENT_PROVIDERS.has(provider) ? "Test connection" : "Send test"}
            </button>
          </div>
          {testResult && (
            <p className={`text-xs mt-2 ${testResult.success ? "text-clinical" : "text-danger"}`}>
              {testResult.success ? "✓ " : "✗ "}
              {testResult.message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function VoicePersonaPanel() {
  const [personas, setPersonas] = useState<{ assistants: any[]; phone_numbers: any[] }>({ assistants: [], phone_numbers: [] });
  const [settingsForm, setSettingsForm] = useState<Record<string, any>>({ default_language: "en", supported_languages: ["en"] });
  const [customLanguage, setCustomLanguage] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    try {
      const [personaList, existing] = await Promise.all([
        api.listVoicePersonas(),
        api.getVoicePersonaSettings(),
      ]);
      setPersonas(personaList);
      if (existing) {
        setSettingsForm({
          default_language: existing.default_language || "en",
          supported_languages: existing.supported_languages || ["en"],
          voice_persona_id: existing.voice_persona_id || "",
          phone_number_id: existing.phone_number_id || "",
          greeting_script: existing.greeting_script || "",
          review_link: existing.review_link || "",
        });
      }
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function toggleLanguage(code: string) {
    const current: string[] = settingsForm.supported_languages || [];
    const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
    setSettingsForm({ ...settingsForm, supported_languages: next });
  }

  function addCustomLanguage() {
    if (!customLanguage.trim()) return;
    const current: string[] = settingsForm.supported_languages || [];
    setSettingsForm({ ...settingsForm, supported_languages: [...current, customLanguage.trim()] });
    setCustomLanguage("");
  }

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await api.saveVoicePersonaSettings(settingsForm);
      setSaved(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border border-line rounded-lg bg-surface p-5 mt-4">
      <h3 className="text-base font-medium text-ink mb-1">Voice AI Persona &amp; Languages</h3>
      <p className="text-xs text-muted mb-4">
        Choose which languages patients can be called in and which assistant/voice to use.
      </p>

      {error && <p className="text-sm text-danger mb-3">{error}</p>}

      <div className="space-y-4">
        <div>
          <label className="block text-xs text-ink/70 mb-1">Assistant / voice persona</label>
          <select
            value={settingsForm.voice_persona_id || ""}
            onChange={(e) => setSettingsForm({ ...settingsForm, voice_persona_id: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          >
            <option value="">Select an assistant...</option>
            {personas.assistants.map((a: any) => (
              <option key={a.id} value={a.id}>{a.name || a.id}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-ink/70 mb-1">Phone number to call from</label>
          <select
            value={settingsForm.phone_number_id || ""}
            onChange={(e) => setSettingsForm({ ...settingsForm, phone_number_id: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          >
            <option value="">Select a phone number...</option>
            {personas.phone_numbers.map((p: any) => (
              <option key={p.id} value={p.id}>{p.number || p.name || p.id}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-ink/70 mb-1">Default language</label>
          <select
            value={settingsForm.default_language || "en"}
            onChange={(e) => setSettingsForm({ ...settingsForm, default_language: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          >
            {LANGUAGE_OPTIONS.map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-ink/70 mb-1">Supported languages</label>
          <div className="flex flex-wrap gap-3 mb-2">
            {LANGUAGE_OPTIONS.map((l) => (
              <label key={l.code} className="flex items-center gap-1.5 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={(settingsForm.supported_languages || []).includes(l.code)}
                  onChange={() => toggleLanguage(l.code)}
                />
                {l.label}
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              placeholder="Custom language label"
              value={customLanguage}
              onChange={(e) => setCustomLanguage(e.target.value)}
              className="flex-1 border rounded-md px-3 h-8 text-[13px] bg-surface text-ink"
            />
            <button onClick={addCustomLanguage} className="text-[13px] font-medium bg-primary text-onPrimary px-3 h-8 rounded-md hover:bg-primaryDark">
              Add
            </button>
          </div>
          {(settingsForm.supported_languages || []).length > 0 && (
            <p className="text-xs text-muted mt-2">
              Enabled: {(settingsForm.supported_languages || []).join(", ")}
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs text-ink/70 mb-1">Greeting script override (optional)</label>
          <textarea
            value={settingsForm.greeting_script || ""}
            onChange={(e) => setSettingsForm({ ...settingsForm, greeting_script: e.target.value })}
            rows={3}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs text-ink/70 mb-1">Google review link (for feedback calls)</label>
          <input
            value={settingsForm.review_link || ""}
            onChange={(e) => setSettingsForm({ ...settingsForm, review_link: e.target.value })}
            placeholder="https://g.page/r/..."
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          />
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="bg-primary text-onPrimary text-sm font-medium px-3 h-8 rounded-md hover:bg-primaryDark disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save persona settings"}
        </button>
        {saved && <span className="text-xs text-clinical ml-3">Saved</span>}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const [catalog, setCatalog] = useState<Record<string, string[]>>({});
  const [configured, setConfigured] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<any>(null);

  useEffect(() => { api.me().then(setMe).catch(() => {}); }, []);

  async function loadAll() {
    try {
      const [cat, list] = await Promise.all([api.integrationCatalog(), api.listIntegrations()]);
      setCatalog(cat);
      setConfigured(list);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  return (
    <div>
      <PageHeader title="Settings" />

      <ClinicProfileCard canEdit={me?.role === "admin"} />
      <FeeScheduleSection canEdit={me?.role === "admin"} />
      {me?.role === "admin" && <AiSettings Section={SettingsSection} />}

      <SettingsSection title="Connected services" blurb="Email, SMS, WhatsApp and AI providers. Changes apply straight away.">
      {error && !error.includes("permission") && <p className="text-sm text-danger mb-4">{error}</p>}
      {error?.includes("permission") && (
        <p className="text-sm text-muted mb-4">Only admin accounts can manage connected services.</p>
      )}

      <div className="space-y-3 max-w-2xl">
        {/* Razorpay has no feature behind it yet (no payment links), so it isn't offered. */}
        {Object.entries(catalog).filter(([provider]) => provider !== "razorpay").map(([provider, fields]) => {
          const providerConfig = configured.find((c) => c.provider === provider);
          return (
            <div key={provider}>
              <ProviderCard
                provider={provider}
                fields={fields}
                configured={providerConfig}
                onSaved={loadAll}
              />
              {provider === "voice_ai" && providerConfig?.is_active && <VoicePersonaPanel />}
              {provider === "twilio_whatsapp" && providerConfig?.is_active && <WhatsAppTemplates />}
            </div>
          );
        })}
      </div>
      </SettingsSection>
    </div>
  );
}

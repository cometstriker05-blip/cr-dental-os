"use client";

import { useEffect, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { API_BASE } from "@/lib/api";

// The Dental OS owner console: add clinics, see how each is used, pause one.
// Owners are separate from every clinic's staff; their token only works here.

type Clinic = {
  id: string; slug: string; name: string; status: string; invoice_prefix: string | null; first_clinic: boolean;
  staff?: number; patients?: number; appointments_this_month?: number; ai_cost_this_month_usd?: number;
  admin_email?: string | null; error?: string;
};

const TOKEN_KEY = "dental_os_platform_token";

async function call<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const res = await fetch(`${API_BASE}/platform${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(typeof body.detail === "string" ? body.detail : "Something went wrong"), { status: res.status });
  return body as T;
}

const input = "w-full border border-line rounded-md px-3 h-9 text-[14px] bg-surface text-ink";
const label = "block text-[13px] text-muted mb-1";

function SignIn({ onToken }: { onToken: (t: string) => void }) {
  const [setupOpen, setSetupOpen] = useState<boolean | null>(null);
  const [form, setForm] = useState({ name: "", email: "", password: "", code: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { call<{ open: boolean }>("/setup").then((r) => setSetupOpen(r.open)).catch(() => setSetupOpen(false)); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = setupOpen
        ? await call<{ access_token: string }>("/setup", { method: "POST", headers: { "X-Setup-Token": form.code },
            body: JSON.stringify({ name: form.name, email: form.email, password: form.password }) })
        : await call<{ access_token: string }>("/login", { method: "POST", body: JSON.stringify({ email: form.email, password: form.password }) });
      onToken(r.access_token);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (setupOpen === null) return <div className="min-h-screen bg-paper" />;  // don't flash the wrong form

  return (
    <div className="min-h-screen bg-paper flex items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-[380px] bg-surface border border-line rounded-xl px-6 py-7 space-y-4">
        <div className="flex items-center gap-2.5">
          <LogoMark size={28} />
          <div>
            <p className="text-sm font-semibold text-ink">Dental OS owner console</p>
            <p className="text-xs text-muted">{setupOpen ? "Create the first owner account" : "Sign in"}</p>
          </div>
        </div>
        {setupOpen && (
          <div>
            <label className={label} htmlFor="p-name">Your name</label>
            <input id="p-name" required className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
        )}
        <div>
          <label className={label} htmlFor="p-email">Email</label>
          <input id="p-email" type="email" required className={input} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="p-pass">Password</label>
          <input id="p-pass" type="password" required className={input} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          {setupOpen && <p className="text-xs text-muted mt-1">At least 8 characters, mixing letters with numbers or symbols.</p>}
        </div>
        {setupOpen && (
          <div>
            <label className={label} htmlFor="p-code">Setup code</label>
            <input id="p-code" required className={input} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            <p className="text-xs text-muted mt-1">The PLATFORM_SETUP_TOKEN value from the backend&apos;s settings in Vercel.</p>
          </div>
        )}
        {error && <p className="text-[13px] text-danger">{error}</p>}
        <button disabled={busy} className="w-full h-9 rounded-md bg-primary text-onPrimary text-sm font-medium hover:bg-primaryDark disabled:opacity-50">
          {busy ? "Please wait…" : setupOpen ? "Create owner account" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

function NewClinic({ token, onCreated }: { token: string; onCreated: () => void }) {
  const [form, setForm] = useState({ name: "", admin_name: "", admin_email: "", invoice_prefix: "" });
  const [result, setResult] = useState<{ name: string; email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await call<any>("/clinics", { method: "POST", body: JSON.stringify({ ...form, invoice_prefix: form.invoice_prefix || null }) }, token);
      setResult({ name: r.clinic.name, email: r.admin_email, password: r.temporary_password });
      setForm({ name: "", admin_name: "", admin_email: "", invoice_prefix: "" });
      onCreated();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="border border-line rounded-xl p-5 space-y-2">
        <p className="text-sm font-semibold text-ink">{result.name} is ready</p>
        <p className="text-[13px] text-muted">Send the clinic admin these details. They&apos;ll choose their own password the first time they sign in. This password isn&apos;t shown again.</p>
        <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-[13px]">
          <dt className="text-muted">Sign in at</dt><dd className="text-ink break-all">{typeof window !== "undefined" ? window.location.origin : ""}</dd>
          <dt className="text-muted">Email</dt><dd className="text-ink">{result.email}</dd>
          <dt className="text-muted">Password</dt><dd className="text-ink font-mono">{result.password}</dd>
        </dl>
        <button onClick={() => setResult(null)} className="text-[13px] font-medium text-clinical hover:underline">Add another clinic</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="border border-line rounded-xl p-5 space-y-3">
      <p className="text-sm font-semibold text-ink">Add a clinic</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="c-name">Clinic name</label>
          <input id="c-name" required minLength={2} className={input} placeholder="e.g. Bright Smile Dental" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="c-prefix">Invoice prefix (optional)</label>
          <input id="c-prefix" maxLength={10} className={input} placeholder="e.g. BSD" value={form.invoice_prefix} onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value.toUpperCase() })} />
        </div>
        <div>
          <label className={label} htmlFor="c-admin">Admin&apos;s name</label>
          <input id="c-admin" required className={input} placeholder="e.g. Dr. Bala" value={form.admin_name} onChange={(e) => setForm({ ...form, admin_name: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="c-email">Admin&apos;s sign-in email</label>
          <input id="c-email" type="email" required className={input} value={form.admin_email} onChange={(e) => setForm({ ...form, admin_email: e.target.value })} />
        </div>
      </div>
      {error && <p className="text-[13px] text-danger">{error}</p>}
      <button disabled={busy} className="h-9 px-4 rounded-md bg-primary text-onPrimary text-sm font-medium hover:bg-primaryDark disabled:opacity-50">
        {busy ? "Creating…" : "Create clinic"}
      </button>
    </form>
  );
}

export default function PlatformPage() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [clinics, setClinics] = useState<Clinic[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try { setToken(localStorage.getItem(TOKEN_KEY)); } catch {}
    setReady(true);
  }, []);

  function signIn(t: string) {
    try { localStorage.setItem(TOKEN_KEY, t); } catch {}
    setToken(t);
  }

  function signOut() {
    try { localStorage.removeItem(TOKEN_KEY); } catch {}
    setToken(null);
    setClinics(null);
  }

  async function load(t = token) {
    if (!t) return;
    try {
      setClinics(await call<Clinic[]>("/clinics", {}, t));
      setError(null);
    } catch (err: any) {
      if (err.status === 401) signOut();
      else setError(err.message);
    }
  }

  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function setStatus(c: Clinic, status: string) {
    if (status === "suspended" && !window.confirm(`Pause ${c.name}? Its staff won't be able to use Dental OS until you resume it. No data is deleted.`)) return;
    await call(`/clinics/${c.id}`, { method: "PATCH", body: JSON.stringify({ status }) }, token).catch((e) => setError(e.message));
    load();
  }

  if (!ready) return null;
  if (!token) return <SignIn onToken={signIn} />;

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-[1100px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="flex items-center gap-3">
          <LogoMark size={28} />
          <h1 className="text-lg font-semibold text-ink flex-1">Dental OS · clinics</h1>
          <button onClick={signOut} className="text-[13px] text-muted hover:text-ink">Sign out</button>
        </div>

        <NewClinic token={token} onCreated={() => load()} />

        {error && <p className="text-[13px] text-danger">{error}</p>}
        <div className="border border-line rounded-xl bg-surface overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-muted border-b border-line">
                <th className="px-4 py-2.5 font-medium">Clinic</th>
                <th className="px-4 py-2.5 font-medium">Admin</th>
                <th className="px-4 py-2.5 font-medium text-right">Staff</th>
                <th className="px-4 py-2.5 font-medium text-right">Patients</th>
                <th className="px-4 py-2.5 font-medium text-right">Visits this month</th>
                <th className="px-4 py-2.5 font-medium text-right">AI this month</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {clinics === null && <tr><td colSpan={8} className="px-4 py-6 text-muted">Loading…</td></tr>}
              {clinics?.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <p className="text-ink font-medium">{c.name}</p>
                    <p className="text-xs text-faint">{c.slug}{c.invoice_prefix ? ` · ${c.invoice_prefix}` : ""}{c.first_clinic ? " · first clinic" : ""}</p>
                  </td>
                  <td className="px-4 py-3 text-muted">{c.admin_email || "-"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.staff ?? "-"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.patients ?? "-"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.appointments_this_month ?? "-"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">${(c.ai_cost_this_month_usd ?? 0).toFixed(2)}</td>
                  <td className="px-4 py-3">
                    <span className={c.status === "active" ? "text-success" : "text-warning"}>{c.status === "active" ? "Active" : "Paused"}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {c.status === "active"
                      ? <button onClick={() => setStatus(c, "suspended")} className="text-[13px] text-muted hover:text-danger">Pause</button>
                      : <button onClick={() => setStatus(c, "active")} className="text-[13px] text-clinical hover:underline">Resume</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-faint">Each clinic&apos;s data lives in its own separate section of the database; clinics never see each other&apos;s records.</p>
      </div>
    </div>
  );
}

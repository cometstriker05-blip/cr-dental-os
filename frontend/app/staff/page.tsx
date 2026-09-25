"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import StatCard from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { passwordIsValid } from "@/components/PasswordField";

const ROLES = [
  { value: "doctor", label: "Doctor" },
  { value: "receptionist", label: "Receptionist" },
  { value: "admin", label: "Admin" },
];

/** Readable temporary password, e.g. "Molar-4827-Tide". Avoids look-alike characters. */
function generateTempPassword() {
  const words = ["Molar", "Smile", "Crown", "Enamel", "Tide", "Pearl", "Canine", "Bright", "Floss", "Fresh"];
  const pick = () => words[Math.floor(Math.random() * words.length)];
  const digits = String(Math.floor(1000 + Math.random() * 9000));
  return `${pick()}-${digits}-${pick()}`;
}

function lastSeen(iso?: string | null) {
  if (!iso) return "Never signed in";
  const d = new Date(iso.endsWith("Z") ? iso : iso + "Z");
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "Signed in today";
  if (days === 1) return "Signed in yesterday";
  if (days < 30) return `Signed in ${days} days ago`;
  return `Last sign-in ${d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;
}

const EMPTY_FORM = { name: "", email: "", password: "", role: "doctor", specialization: "", phone: "", qualification: "", registration_number: "" };

export default function StaffPage() {
  const { toast } = useToast();
  const [staff, setStaff] = useState<any[]>([]);
  const [me, setMe] = useState<any>(null);
  const [tab, setTab] = useState<"doctor" | "general">("doctor");
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState<any>(null);
  const [resetting, setResetting] = useState<any>(null);
  const [tempPassword, setTempPassword] = useState("");
  const [resetDone, setResetDone] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState<any>(null);

  async function load() {
    try {
      setStaff(await api.listStaff());
    } catch (e: any) {
      setLoadError(e.message);
    }
  }

  useEffect(() => {
    load();
    api.me().then(setMe).catch(() => {});
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await api.registerStaff({ ...form, email: form.email.trim() });
      toast(`${form.name} added. Share their temporary password — they'll choose their own at first sign-in.`, "success");
      setForm(EMPTY_FORM);
      setShowForm(false);
      load();
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateStaff(editing.id, {
        name: editing.name,
        phone: editing.phone || null,
        role: editing.role,
        specialization: editing.role === "doctor" ? editing.specialization || null : null,
        qualification: editing.role === "doctor" ? editing.qualification || null : null,
        registration_number: editing.role === "doctor" ? editing.registration_number || null : null,
      });
      toast("Staff details saved", "success");
      setEditing(null);
      load();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setSaving(true);
    try {
      await api.resetStaffPassword(resetting.id, tempPassword);
      setResetDone(true);
      load();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate() {
    try {
      await api.deactivateStaff(confirmDeactivate.id);
      toast(`${confirmDeactivate.name} can no longer sign in`, "success");
      setConfirmDeactivate(null);
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  async function handleReactivate(s: any) {
    try {
      await api.reactivateStaff(s.id);
      toast(`${s.name} reactivated`, "success");
      load();
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  const doctors = staff.filter((s) => s.role === "doctor");
  const general = staff.filter((s) => s.role !== "doctor");
  const shown = tab === "doctor" ? doctors : general;

  return (
    <div>
      <div className="flex items-start sm:items-center justify-between gap-4 mb-6 flex-col sm:flex-row">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Staff List</h2>
          <p className="text-sm text-muted">Manage doctor, front-desk and admin accounts.</p>
        </div>
        <Button
          onClick={() => {
            setForm({ ...EMPTY_FORM, role: tab === "doctor" ? "doctor" : "receptionist", password: generateTempPassword() });
            setFormError(null);
            setShowForm(true);
          }}
        >
          + Add staff
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <StatCard label="Doctors" value={String(doctors.filter((d) => d.is_active).length)} />
        <StatCard label="General staff" value={String(general.filter((d) => d.is_active).length)} />
      </div>

      {loadError && (
        <p className="text-sm text-danger mb-4">
          {loadError.includes("permission") ? "Only admin accounts can manage staff." : loadError}
        </p>
      )}

      <div className="flex gap-6 border-b border-line mb-4" role="tablist">
        {(["doctor", "general"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`text-sm pb-3 border-b-2 transition-colors ${tab === t ? "border-primary text-primary font-medium" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t === "doctor" ? `Doctors (${doctors.length})` : `General staff (${general.length})`}
          </button>
        ))}
      </div>

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {shown.length === 0 && <p className="px-5 py-8 text-sm text-muted text-center">No staff in this category yet.</p>}
        {shown.map((s) => {
          const isMe = me?.id === s.id;
          return (
            <div key={s.id} className={`px-5 py-4 flex flex-wrap items-center gap-4 ${s.is_active ? "" : "opacity-60"}`}>
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm shrink-0">
                {s.name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-[12rem]">
                <p className="text-ink font-medium text-sm flex items-center gap-2 flex-wrap">
                  {s.name}
                  {isMe && <span className="text-[10px] uppercase tracking-wide text-muted">You</span>}
                  <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-ink/5 text-muted">{s.role}</span>
                  {!s.is_active && <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-danger/10 text-danger">Deactivated</span>}
                  {s.is_active && s.must_change_password && (
                    <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-warning/10 text-warning">Temporary password</span>
                  )}
                </p>
                <p className="text-muted text-xs mt-0.5">
                  {[s.qualification, s.specialization, s.registration_number ? `Reg. ${s.registration_number}` : null, s.email, s.phone].filter(Boolean).join(" · ")}
                </p>
                <p className="text-muted/80 text-[11px] mt-0.5">{lastSeen(s.last_login_at)}</p>
              </div>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => setEditing({ ...s })}>Edit</Button>
                {s.is_active && !isMe && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { setResetting(s); setTempPassword(generateTempPassword()); setResetDone(false); }}
                  >
                    Reset password
                  </Button>
                )}
                {s.is_active && !isMe && (
                  <Button variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => setConfirmDeactivate(s)}>
                    Deactivate
                  </Button>
                )}
                {!s.is_active && (
                  <Button variant="outline" size="sm" onClick={() => handleReactivate(s)}>Reactivate</Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add staff */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add new staff">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Role">
            {ROLES.map((r) => (
              <button
                key={r.value}
                type="button"
                role="radio"
                aria-checked={form.role === r.value}
                onClick={() => setForm({ ...form, role: r.value })}
                className={`border rounded-md py-2 text-sm ${form.role === r.value ? "border-primary text-primary bg-primary/5" : "border-line text-muted hover:text-ink"}`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div>
            <Label htmlFor="sf-name">Full name</Label>
            <Input id="sf-name" required autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          {form.role === "doctor" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="sf-spec">Specialization</Label>
                <Input id="sf-spec" placeholder="e.g. Endodontics" value={form.specialization} onChange={(e) => setForm({ ...form, specialization: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="sf-qual">Qualification</Label>
                <Input id="sf-qual" placeholder="e.g. BDS, MDS" value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} />
              </div>
              <div className="col-span-2">
                <Label htmlFor="sf-reg">Dental Council registration no.</Label>
                <Input id="sf-reg" placeholder="Printed on prescriptions" value={form.registration_number} onChange={(e) => setForm({ ...form, registration_number: e.target.value })} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="sf-phone">Phone</Label>
              <Input id="sf-phone" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="sf-email">Email (sign-in)</Label>
              <Input id="sf-email" required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          <div>
            <Label htmlFor="sf-pw">Temporary password</Label>
            <div className="flex gap-2">
              <Input id="sf-pw" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="font-mono" />
              <Button type="button" variant="outline" onClick={() => setForm({ ...form, password: generateTempPassword() })}>New</Button>
            </div>
            <p className="text-xs text-muted mt-1">Share this with them — they'll be asked to set their own when they first sign in.</p>
          </div>
          {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}
          <Button type="submit" className="w-full" disabled={saving || !passwordIsValid(form.password)}>
            {saving ? "Creating…" : "Create account"}
          </Button>
        </form>
      </Modal>

      {/* Edit staff */}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit ${editing?.name || ""}`}>
        {editing && (
          <form onSubmit={handleEdit} className="space-y-3">
            <div>
              <Label htmlFor="ef-name">Full name</Label>
              <Input id="ef-name" required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="ef-phone">Phone</Label>
              <Input id="ef-phone" inputMode="tel" value={editing.phone || ""} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} />
            </div>
            <div>
              <Label>Role</Label>
              <div className="grid grid-cols-3 gap-2">
                {ROLES.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    disabled={me?.id === editing.id}
                    onClick={() => setEditing({ ...editing, role: r.value })}
                    className={`border rounded-md py-2 text-sm disabled:opacity-50 ${editing.role === r.value ? "border-primary text-primary bg-primary/5" : "border-line text-muted hover:text-ink"}`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              {me?.id === editing.id && <p className="text-xs text-muted mt-1">You can't change your own role.</p>}
            </div>
            {editing.role === "doctor" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="ef-spec">Specialization</Label>
                  <Input id="ef-spec" value={editing.specialization || ""} onChange={(e) => setEditing({ ...editing, specialization: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="ef-qual">Qualification</Label>
                  <Input id="ef-qual" value={editing.qualification || ""} onChange={(e) => setEditing({ ...editing, qualification: e.target.value })} />
                </div>
                <div className="col-span-2">
                  <Label htmlFor="ef-reg">Dental Council registration no.</Label>
                  <Input id="ef-reg" value={editing.registration_number || ""} onChange={(e) => setEditing({ ...editing, registration_number: e.target.value })} />
                </div>
              </div>
            )}
            <p className="text-xs text-muted">Sign-in email: {editing.email}</p>
            <Button type="submit" className="w-full" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
          </form>
        )}
      </Modal>

      {/* Reset password */}
      <Modal open={!!resetting} onClose={() => setResetting(null)} title={`Reset password — ${resetting?.name || ""}`}>
        {resetting && !resetDone && (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              Sets a temporary password, unlocks the account if it was locked, and signs them out of any open sessions.
              They'll choose a new password at next sign-in.
            </p>
            <div>
              <Label htmlFor="rp-pw">Temporary password</Label>
              <div className="flex gap-2">
                <Input id="rp-pw" value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} className="font-mono" />
                <Button type="button" variant="outline" onClick={() => setTempPassword(generateTempPassword())}>New</Button>
              </div>
            </div>
            <Button className="w-full" onClick={handleReset} disabled={saving || !passwordIsValid(tempPassword)}>
              {saving ? "Resetting…" : "Reset password"}
            </Button>
          </div>
        )}
        {resetting && resetDone && (
          <div className="space-y-4">
            <p className="text-sm text-ink">Done. Give {resetting.name} this temporary password:</p>
            <div className="flex gap-2">
              <code className="flex-1 font-mono text-base bg-paper border border-line rounded-md px-3 py-2 select-all">{tempPassword}</code>
              <Button
                variant="outline"
                onClick={() => { navigator.clipboard?.writeText(tempPassword); toast("Copied", "success"); }}
              >
                Copy
              </Button>
            </div>
            <Button className="w-full" variant="outline" onClick={() => setResetting(null)}>Close</Button>
          </div>
        )}
      </Modal>

      {/* Deactivate confirm */}
      <Modal
        open={!!confirmDeactivate}
        onClose={() => setConfirmDeactivate(null)}
        title={`Deactivate ${confirmDeactivate?.name || ""}?`}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmDeactivate(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDeactivate}>Deactivate</Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          They'll be signed out and can't sign in again. Their appointments, notes and history stay intact,
          and you can reactivate them any time.
        </p>
      </Modal>
    </div>
  );
}

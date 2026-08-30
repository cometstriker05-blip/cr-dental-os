"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import StatCard from "@/components/StatCard";

export default function StaffPage() {
  const [staff, setStaff] = useState<any[]>([]);
  const [tab, setTab] = useState<"doctor" | "general">("doctor");
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "", email: "", password: "", role: "doctor", specialization: "", phone: "",
  });

  async function load() {
    try {
      const data = await api.listStaff();
      setStaff(data);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.registerStaff(form);
      setForm({ name: "", email: "", password: "", role: "doctor", specialization: "", phone: "" });
      setShowForm(false);
      load();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function handleDeactivate(id: string) {
    await api.deactivateStaff(id);
    load();
  }

  const doctors = staff.filter((s) => s.role === "doctor");
  const general = staff.filter((s) => s.role !== "doctor");
  const shown = tab === "doctor" ? doctors : general;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Staff List</h2>
          <p className="text-sm text-muted">Manage doctors and general staff accounts.</p>
        </div>
        <button
          onClick={() => {
            // Default the new-staff role to match the tab you're on, so adding
            // from "General Staff" starts as receptionist, not doctor.
            setForm({ ...form, role: tab === "doctor" ? "doctor" : "receptionist" });
            setShowForm(true);
          }}
          className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150"
        >
          + Add staff
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <StatCard label="Doctors" value={String(doctors.length)} />
        <StatCard label="General staff" value={String(general.length)} />
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}
      {error?.includes("permission") && (
        <p className="text-sm text-accent mb-4">Only admin accounts can manage staff.</p>
      )}

      <div className="flex gap-6 border-b border-line mb-4">
        <button
          onClick={() => setTab("doctor")}
          className={`text-sm pb-3 border-b-2 transition-colors ${tab === "doctor" ? "border-primary text-primary font-medium" : "border-transparent text-muted"}`}
        >
          Doctor Staff
        </button>
        <button
          onClick={() => setTab("general")}
          className={`text-sm pb-3 border-b-2 transition-colors ${tab === "general" ? "border-primary text-primary font-medium" : "border-transparent text-muted"}`}
        >
          General Staff
        </button>
      </div>

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {shown.length === 0 && <p className="px-5 py-4 text-sm text-muted">No staff in this category yet.</p>}
        {shown.map((s) => (
          <div key={s.id} className="px-5 py-3.5 flex items-center gap-4">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium text-sm shrink-0">
              {s.name.charAt(0)}
            </div>
            <div className="flex-1">
              <p className="text-ink font-medium text-sm">{s.name}</p>
              <p className="text-muted text-xs">{s.specialization || s.role} · {s.email}</p>
            </div>
            {!s.is_active ? (
              <span className="text-xs text-muted">Deactivated</span>
            ) : (
              <button onClick={() => handleDeactivate(s.id)} className="text-xs text-danger hover:underline">
                Deactivate
              </button>
            )}
          </div>
        ))}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add new staff">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setForm({ ...form, role: "doctor" })}
              className={`border rounded-md py-2 text-sm ${form.role === "doctor" ? "border-primary text-primary bg-primary/5" : "border-line text-muted"}`}
            >
              Doctor
            </button>
            <button
              type="button"
              onClick={() => setForm({ ...form, role: "receptionist" })}
              className={`border rounded-md py-2 text-sm ${form.role === "receptionist" ? "border-primary text-primary bg-primary/5" : "border-line text-muted"}`}
            >
              Receptionist
            </button>
          </div>
          <input
            required
            placeholder="Full name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          />
          {form.role === "doctor" && (
            <input
              placeholder="Specialization (e.g. Orthodontics)"
              value={form.specialization}
              onChange={(e) => setForm({ ...form, specialization: e.target.value })}
              className="w-full border border-line rounded-md px-3 py-2 text-sm"
            />
          )}
          <input
            placeholder="Phone number"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          />
          <input
            required
            type="email"
            placeholder="Email address"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          />
          <input
            required
            type="password"
            placeholder="Temporary password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          />
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">
            Create account
          </button>
        </form>
      </Modal>
    </div>
  );
}

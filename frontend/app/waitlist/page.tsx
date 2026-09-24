"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import PatientPicker, { type PickedPatient } from "@/components/PatientPicker";
import BookingModal from "@/components/BookingModal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { formatDate, phoneForLinks, titleCase } from "@/lib/format";

const WAITLIST_TABS = ["waiting", "contacted", "scheduled", "expired"] as const;
const input = "w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink";

export default function WaitlistPage() {
  const { toast } = useToast();
  const [entries, setEntries] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [tab, setTab] = useState<(typeof WAITLIST_TABS)[number]>("waiting");
  const [showForm, setShowForm] = useState(false);
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [form, setForm] = useState({ doctor_id: "", preferred_date: "", reason: "" });
  const [booking, setBooking] = useState<any | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await api.listWaitlist(tab));
    } catch (e: any) {
      toast(e.message, "error");
    }
  }, [tab, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.listDoctors().then(setDoctors).catch(() => {}); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!patient) return toast("Choose a patient", "error");
    try {
      await api.addToWaitlist({ patient_id: patient.id, doctor_id: form.doctor_id || null, preferred_date: form.preferred_date || null, reason: form.reason || null });
      setShowForm(false);
      toast(`${patient.full_name} added to the waitlist`, "success");
      if (tab === "waiting") load(); else setTab("waiting");
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function updateStatus(id: string, status: string) {
    if (status !== tab) setEntries((prev) => prev.filter((e) => e.id !== id));
    try {
      await api.updateWaitlistStatus(id, status);
    } catch (err: any) {
      toast(err.message, "error");
      load();
    }
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Waitlist</h2>
          <p className="text-sm text-muted">Patients who want an earlier slot — call them when one opens up.</p>
        </div>
        <Button onClick={() => { setPatient(null); setForm({ doctor_id: "", preferred_date: "", reason: "" }); setShowForm(true); }}>+ Add to waitlist</Button>
      </div>

      <div className="flex gap-6 border-b border-line mb-4" role="tablist">
        {WAITLIST_TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`text-sm pb-3 border-b-2 transition-colors ${tab === t ? "border-primary text-primary font-medium" : "border-transparent text-muted hover:text-ink"}`}>
            {titleCase(t)}
          </button>
        ))}
      </div>

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {entries.length === 0 && <p className="px-5 py-10 text-sm text-muted text-center">No {tab} entries.</p>}
        {entries.map((w) => (
          <div key={w.id} className="px-5 py-3.5 flex flex-wrap items-center gap-4 text-sm">
            <div className="flex-1 min-w-[12rem]">
              <Link href={`/patients/${w.patient_id}`} className="text-ink font-medium hover:text-primary">{w.patient_name || "Patient"}</Link>
              <p className="text-muted text-xs">
                {[w.reason, w.doctor_name ? `prefers ${w.doctor_name}` : null, w.preferred_date ? `from ${formatDate(w.preferred_date)}` : null, `added ${formatDate(w.created_at)}`]
                  .filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {w.patient_phone && (
                <Button asChild size="sm" variant="ghost"><a href={`tel:+${phoneForLinks(w.patient_phone)}`}>Call</a></Button>
              )}
              {tab !== "scheduled" && (
                <Button size="sm" variant="outline" onClick={() => setBooking(w)}>Book slot</Button>
              )}
              <select aria-label="Status" value={w.status} onChange={(e) => updateStatus(w.id, e.target.value)}
                className="text-xs border border-line rounded-md px-2 py-1.5 bg-surface text-ink">
                {WAITLIST_TABS.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
            </div>
          </div>
        ))}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Add to waitlist">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <Label>Patient</Label>
            <PatientPicker value={patient} onChange={setPatient} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="wl-doc">Doctor</Label>
              <select id="wl-doc" value={form.doctor_id} onChange={(e) => setForm({ ...form, doctor_id: e.target.value })} className={input}>
                <option value="">Any doctor</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="wl-date">Available from</Label>
              <input id="wl-date" type="date" value={form.preferred_date} onChange={(e) => setForm({ ...form, preferred_date: e.target.value })} className={input} />
            </div>
          </div>
          <div>
            <Label htmlFor="wl-reason">Reason</Label>
            <input id="wl-reason" placeholder="e.g. Wants an earlier RCT slot" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={input} />
          </div>
          <Button type="submit" className="w-full">Add to waitlist</Button>
        </form>
      </Modal>

      <BookingModal
        open={!!booking}
        onClose={() => setBooking(null)}
        doctors={doctors}
        initial={booking ? { patient: { id: booking.patient_id, full_name: booking.patient_name, phone: booking.patient_phone }, doctorId: booking.doctor_id || undefined } : undefined}
        onSaved={async () => {
          const entry = booking;
          setBooking(null);
          toast(`${entry.patient_name} booked`, "success");
          await updateStatus(entry.id, "scheduled");
        }}
      />
    </div>
  );
}

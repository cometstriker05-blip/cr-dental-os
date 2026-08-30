"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import SlideOver from "@/components/SlideOver";
import StatusBadge from "@/components/StatusBadge";
import { useToast } from "@/components/Toast";
import { printDaySheet } from "@/lib/print";
import { INTEGRATIONS_ENABLED } from "@/lib/config";

const HOURS = Array.from({ length: 14 }, (_, i) => i + 8); // 8am - 9pm (covers evening clinic hours)

const STATUS_COLORS: Record<string, string> = {
  scheduled: "bg-primary/10 border-primary/30 text-primary",
  confirmed: "bg-clinical/10 border-clinical/30 text-clinical",
  checked_in: "bg-primary/10 border-primary/30 text-primary",
  in_progress: "bg-warning/10 border-warning/30 text-warning",
  completed: "bg-success/10 border-success/30 text-success",
  cancelled: "bg-danger/10 border-danger/30 text-danger line-through",
  no_show: "bg-danger/10 border-danger/30 text-danger",
};

// Use LOCAL date parts (not toISOString, which is UTC) so the day bucket matches
// the local-time hour bucketing below — otherwise a late-evening appointment can
// land on the wrong calendar day and vanish from the grid.
function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDays(d: Date, n: number) {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
}

function NoShowRiskDot({ score }: { score?: number | null }) {
  if (score == null) return null;
  if (score > 0.6) return <span title="High no-show risk" className="inline-block w-2 h-2 rounded-full bg-danger" />;
  if (score >= 0.3) return <span title="Moderate no-show risk" className="inline-block w-2 h-2 rounded-full bg-warning" />;
  return null;
}

export default function AppointmentsPage() {
  const [appointments, setAppointments] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState(() => new Date());
  const { toast } = useToast();

  const [form, setForm] = useState({
    patient_id: "", doctor_id: "", start_time: "", end_time: "", reason: "",
  });

  async function loadAll() {
    try {
      const [appts, pats, docs] = await Promise.all([
        api.listAppointments(),
        api.listPatients(),
        api.listDoctors(),
      ]);
      setAppointments(appts);
      setPatients(pats);
      setDoctors(docs);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.createAppointment(form);
      setForm({ patient_id: "", doctor_id: "", start_time: "", end_time: "", reason: "" });
      setShowForm(false);
      toast("Appointment booked", "success");
      loadAll();
    } catch (e: any) {
      setError(e.message);
      toast(e.message || "Could not book appointment", "error");
    }
  }

  async function updateStatus(id: string, status: string) {
    // Optimistic: reflect the new status locally and close the panel right away,
    // so the dropdown feels instant instead of waiting on a full refetch from a
    // cold-start serverless backend. loadAll() reconciles afterward; on error we
    // revert by refetching and surface the message.
    setAppointments((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
    setSelected(null);
    try {
      await api.updateAppointment(id, { status });
      toast(`Status updated to ${status.replace(/_/g, " ")}`, "success");
    } catch (e: any) {
      setError(e.message);
      toast(e.message || "Could not update status", "error");
    }
    loadAll();
  }

  async function sendReminder(channel: string) {
    if (!selected) return;
    try {
      const log = await api.sendAppointmentReminder(selected.id, channel);
      if (log.status === "sent") toast(`Reminder sent via ${channel}`, "success");
      else toast(log.error || `Could not send ${channel} reminder`, "error");
    } catch (e: any) {
      toast(e.message || "Could not send reminder", "error");
    }
  }

  const todaysAppts = appointments.filter((a) => dateKey(new Date(a.start_time)) === dateKey(day));
  // Appointments on the selected day that fall outside the 8am–5pm grid would
  // otherwise be invisible — surface them in a separate list below the grid.
  const offHoursAppts = todaysAppts.filter((a) => {
    const h = new Date(a.start_time).getHours();
    return h < HOURS[0] || h > HOURS[HOURS.length - 1];
  });
  const patientById = (id: string) => patients.find((p) => p.id === id);
  const doctorById = (id: string) => doctors.find((d) => d.id === id);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Reservations</h2>
          <p className="text-sm text-muted">{todaysAppts.length} appointment(s) on {day.toLocaleDateString()}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-line rounded-lg overflow-hidden">
            <button
              onClick={() => setDay((d) => addDays(d, -1))}
              aria-label="Previous day"
              className="px-2.5 py-2 text-muted hover:bg-paper hover:text-ink transition-colors"
            >
              ‹
            </button>
            <input
              type="date"
              value={dateKey(day)}
              onChange={(e) => {
                const [y, m, d] = e.target.value.split("-").map(Number);
                if (y && m && d) setDay(new Date(y, m - 1, d));
              }}
              className="text-sm px-2 py-2 bg-transparent text-ink border-x border-line focus:outline-none"
            />
            <button
              onClick={() => setDay((d) => addDays(d, 1))}
              aria-label="Next day"
              className="px-2.5 py-2 text-muted hover:bg-paper hover:text-ink transition-colors"
            >
              ›
            </button>
          </div>
          <button
            onClick={() => setDay(new Date())}
            className="text-sm border border-line px-3 py-2 rounded-lg hover:bg-paper"
          >
            Today
          </button>
          <button
            onClick={() => printDaySheet(day, todaysAppts, patientById, doctorById)}
            className="text-sm border border-line px-3 py-2 rounded-lg hover:bg-paper"
          >
            Print day sheet
          </button>
          <button
            onClick={() => setShowForm(true)}
            className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150"
          >
            + New appointment
          </button>
        </div>
      </div>

      {doctors.length === 0 && (
        <p className="text-xs text-accent mb-4 bg-accent/10 px-3 py-2 rounded-lg">
          No doctors registered yet — an admin needs to register a doctor account (Staff List → Add staff) before appointments can be booked.
        </p>
      )}
      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="border border-line rounded-xl bg-surface shadow-card overflow-hidden">
        {HOURS.map((hour) => {
          const slotAppts = todaysAppts.filter((a) => new Date(a.start_time).getHours() === hour);
          return (
            <div key={hour} className="flex border-b border-line last:border-b-0 min-h-[64px]">
              <div className="w-20 shrink-0 px-4 py-3 text-xs text-muted border-r border-line">
                {hour % 12 || 12}{hour < 12 ? "am" : "pm"}
              </div>
              <div className="flex-1 px-3 py-2 flex flex-wrap gap-2">
                {slotAppts.map((a) => {
                  const patient = patientById(a.patient_id);
                  const doctor = doctorById(a.doctor_id);
                  return (
                    <button
                      key={a.id}
                      onClick={() => setSelected(a)}
                      className={`text-left px-3 py-2 rounded-lg border text-xs min-w-[160px] ${STATUS_COLORS[a.status] || "bg-muted/10 border-line text-ink"}`}
                    >
                      <p className="font-medium flex items-center gap-1.5">
                        {patient?.full_name || "Unknown patient"}
                        <NoShowRiskDot score={patient?.no_show_risk_score} />
                      </p>
                      <p className="opacity-70">{a.reason || "Appointment"} · Dr. {doctor?.name?.split(" ").pop() || "?"}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {offHoursAppts.length > 0 && (
        <div className="mt-4">
          <p className="text-xs text-muted uppercase tracking-wider mb-2">Outside clinic hours</p>
          <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
            {offHoursAppts.map((a) => {
              const patient = patientById(a.patient_id);
              const doctor = doctorById(a.doctor_id);
              return (
                <button
                  key={a.id}
                  onClick={() => setSelected(a)}
                  className="w-full text-left px-5 py-3 flex items-center justify-between text-sm hover:bg-paper transition-colors"
                >
                  <div>
                    <p className="text-ink font-medium">{patient?.full_name || "Unknown patient"}</p>
                    <p className="text-muted text-xs">{a.reason || "Appointment"} · Dr. {doctor?.name?.split(" ").pop() || "?"}</p>
                  </div>
                  <span className="text-muted text-xs">{new Date(a.start_time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New appointment">
        <form onSubmit={handleCreate} className="space-y-3">
          <select
            required
            value={form.patient_id}
            onChange={(e) => setForm({ ...form, patient_id: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          >
            <option value="">Select patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
          <select
            required
            value={form.doctor_id}
            onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          >
            <option value="">Select doctor</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-muted mb-1">Start</label>
              <input
                required
                type="datetime-local"
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-muted mb-1">End</label>
              <input
                required
                type="datetime-local"
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
            </div>
          </div>
          <input
            placeholder="Reason"
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          />
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">
            Book appointment
          </button>
        </form>
      </Modal>

      <SlideOver
        open={!!selected}
        onClose={() => setSelected(null)}
        title="Reservation detail"
        footer={
          selected && (
            <>
              <button
                onClick={() => updateStatus(selected.id, "cancelled")}
                className="flex-1 border border-danger/30 text-danger rounded-md py-2 text-sm hover:bg-danger/5"
              >
                Cancel
              </button>
              <button
                onClick={() => updateStatus(selected.id, "confirmed")}
                className="flex-1 bg-primary text-white rounded-md py-2 text-sm hover:bg-primaryDark"
              >
                Confirm
              </button>
            </>
          )
        }
      >
        {selected && (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary font-medium">
                {patientById(selected.patient_id)?.full_name?.charAt(0) || "?"}
              </div>
              <div>
                <p className="font-medium text-ink flex items-center gap-1.5">
                  {patientById(selected.patient_id)?.full_name || "Unknown"}
                  <NoShowRiskDot score={patientById(selected.patient_id)?.no_show_risk_score} />
                </p>
                <p className="text-xs text-muted">{patientById(selected.patient_id)?.phone}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-muted uppercase">Treatment</p>
                <p className="text-ink">{selected.reason || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted uppercase">Doctor</p>
                <p className="text-ink">{doctorById(selected.doctor_id)?.name || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted uppercase">Date & time</p>
                <p className="text-ink">{new Date(selected.start_time).toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-muted uppercase">Status</p>
                <StatusBadge status={selected.status} />
              </div>
            </div>

            {selected.notes && (
              <div>
                <p className="text-xs text-muted uppercase mb-1">Notes</p>
                <p className="text-sm text-ink">{selected.notes}</p>
              </div>
            )}

            <div>
              <p className="text-xs text-muted uppercase mb-2">Change status</p>
              <select
                value={selected.status}
                onChange={(e) => updateStatus(selected.id, e.target.value)}
                className="w-full border border-line rounded-md px-3 py-2 text-sm"
              >
                {["scheduled", "confirmed", "checked_in", "in_progress", "completed", "cancelled", "no_show"].map((s) => (
                  <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
                ))}
              </select>
            </div>

            {INTEGRATIONS_ENABLED && (
              <div>
                <p className="text-xs text-muted uppercase mb-2">Send reminder</p>
                <div className="flex gap-2">
                  <button
                    onClick={() => sendReminder("whatsapp")}
                    className="flex-1 border border-line rounded-md py-2 text-sm text-ink hover:bg-paper"
                  >
                    WhatsApp
                  </button>
                  <button
                    onClick={() => sendReminder("sms")}
                    className="flex-1 border border-line rounded-md py-2 text-sm text-ink hover:bg-paper"
                  >
                    SMS
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </SlideOver>
    </div>
  );
}

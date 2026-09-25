"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import PatientPicker, { type PickedPatient } from "@/components/PatientPicker";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { dateKey, formatTime } from "@/lib/format";

export const REASONS = [
  "Consultation", "Scaling & polishing", "Filling", "Root canal", "Extraction",
  "Crown / bridge", "Implant", "Denture", "Braces / aligners", "Follow-up",
];
const DURATIONS = [15, 30, 45, 60, 90, 120];

// 15-minute steps across clinic hours (8:00 am – 9:00 pm).
const TIMES = Array.from({ length: (21 - 8) * 4 + 1 }, (_, i) => {
  const mins = 8 * 60 + i * 15;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
});

function timeLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return formatTime(new Date(2000, 0, 1, h, m));
}

function roundTo15(d: Date) {
  const r = new Date(d);
  r.setMinutes(Math.ceil(r.getMinutes() / 15) * 15, 0, 0);
  return r;
}

export type BookingInitial = {
  patient?: PickedPatient | null;
  doctorId?: string;
  start?: Date;
  /** When set, the modal reschedules this appointment instead of booking. */
  appointment?: any;
};

export default function BookingModal({
  open,
  onClose,
  onSaved,
  doctors,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (appt: any) => void;
  doctors: any[];
  initial?: BookingInitial;
}) {
  const editing = initial?.appointment;
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [doctorId, setDoctorId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState(30);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dayAppts, setDayAppts] = useState<any[]>([]);

  // The chosen doctor's bookings that day, so taken times are marked in the list
  // instead of the desk finding out on submit.
  useEffect(() => {
    if (!open || !doctorId || !date) { setDayAppts([]); return; }
    const [y, m, d] = date.split("-").map(Number);
    const next = dateKey(new Date(y, m - 1, d + 1));
    let live = true;
    api.listAppointments({ doctor_id: doctorId, date_from: `${date}T00:00:00`, date_to: `${next}T00:00:00` })
      .then((rows: any[]) => { if (live) setDayAppts(rows.filter((a) => !["cancelled", "no_show"].includes(a.status) && a.id !== editing?.id)); })
      .catch(() => live && setDayAppts([]));
    return () => { live = false; };
  }, [open, doctorId, date, editing?.id]);

  const busyUntil = useMemo(() => {
    // For each time option: the patient already booked across it, if any.
    const map: Record<string, string> = {};
    const toMin = (iso: string) => { const x = new Date(iso); return x.getHours() * 60 + x.getMinutes(); };
    for (const t of TIMES) {
      const [h, m] = t.split(":").map(Number);
      const start = h * 60 + m;
      const clash = dayAppts.find((a) => start < toMin(a.end_time) && start + duration > toMin(a.start_time));
      if (clash) map[t] = clash.patient_name || "booked";
    }
    return map;
  }, [dayAppts, duration]);

  // If the suggested time is taken, move to the doctor's next free slot.
  useEffect(() => {
    if (!busyUntil[time]) return;
    const free = TIMES.find((t) => t > time && !busyUntil[t]) || TIMES.find((t) => !busyUntil[t]);
    if (free) setTime(free);
  }, [busyUntil]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      const s = new Date(editing.start_time);
      const e = new Date(editing.end_time);
      setPatient({ id: editing.patient_id, full_name: editing.patient_name || "Patient", phone: editing.patient_phone });
      setDoctorId(editing.doctor_id);
      setDate(dateKey(s));
      setTime(`${String(s.getHours()).padStart(2, "0")}:${String(s.getMinutes()).padStart(2, "0")}`);
      setDuration(Math.max(15, Math.round((e.getTime() - s.getTime()) / 60000)));
      setReason(editing.reason || "");
      setNotes(editing.notes || "");
      return;
    }
    const start = roundTo15(initial?.start || new Date(Date.now() + 60 * 60 * 1000));
    const hhmm = `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`;
    setPatient(initial?.patient || null);
    setDoctorId(initial?.doctorId || (doctors.length === 1 ? doctors[0].id : ""));
    setDate(dateKey(start));
    setTime(TIMES.includes(hhmm) ? hhmm : "10:00");
    setDuration(30);
    setReason("");
    setNotes("");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const endLabel = useMemo(() => {
    if (!date || !time) return "";
    const [h, m] = time.split(":").map(Number);
    return formatTime(new Date(2000, 0, 1, h, m + duration));
  }, [date, time, duration]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!patient) return setError("Choose a patient.");
    if (!doctorId) return setError("Choose a doctor.");
    const [y, mo, d] = date.split("-").map(Number);
    const [h, mi] = time.split(":").map(Number);
    const start = new Date(y, mo - 1, d, h, mi);
    const end = new Date(start.getTime() + duration * 60000);
    // Clinic wall-clock, no timezone suffix — see backend/app/clock.py.
    const local = (x: Date) => `${dateKey(x)}T${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}:00`;
    const payload = {
      doctor_id: doctorId,
      start_time: local(start),
      end_time: local(end),
      reason: reason.trim() || null,
      notes: notes.trim() || null,
    };
    setSaving(true);
    setError(null);
    try {
      const saved = editing
        ? await api.updateAppointment(editing.id, payload)
        : await api.createAppointment({ ...payload, patient_id: patient.id });
      onSaved(saved);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? "Reschedule appointment" : "New appointment"}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label>Patient</Label>
          {editing ? (
            <p className="text-sm text-ink font-medium">{patient?.full_name}</p>
          ) : (
            <PatientPicker value={patient} onChange={setPatient} autoFocus={!initial?.patient} />
          )}
        </div>

        <div>
          <Label htmlFor="bk-doctor">Doctor</Label>
          <select
            id="bk-doctor"
            required
            value={doctorId}
            onChange={(e) => setDoctorId(e.target.value)}
            className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
          >
            <option value="">Select doctor</option>
            {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialization ? ` (${d.specialization})` : ""}</option>)}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="bk-date">Date</Label>
            <input
              id="bk-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
            />
          </div>
          <div>
            <Label htmlFor="bk-time">Time</Label>
            <select
              id="bk-time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
            >
              {TIMES.map((t) => (
                <option key={t} value={t} disabled={!!busyUntil[t] && t !== time}>
                  {timeLabel(t)}{busyUntil[t] ? ` \u00b7 busy (${busyUntil[t]})` : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <Label>Duration {endLabel && <span className="text-muted">· ends {endLabel}</span>}</Label>
          <div className="flex flex-wrap gap-1.5">
            {DURATIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDuration(m)}
                className={`h-7 px-2.5 rounded-md border text-[13px] ${duration === m ? "border-clinical/50 bg-clinical/[0.08] text-clinical font-medium" : "border-line bg-surface text-muted hover:text-ink hover:border-lineStrong"}`}
              >
                {m < 60 ? `${m} min` : `${m / 60} hr${m > 60 ? "s" : ""}`}
              </button>
            ))}
          </div>
        </div>

        <div>
          <Label htmlFor="bk-reason">Treatment</Label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={`h-7 px-2.5 rounded-md border text-[13px] ${reason === r ? "border-clinical/50 bg-clinical/[0.08] text-clinical font-medium" : "border-line bg-surface text-muted hover:border-lineStrong hover:text-ink"}`}
              >
                {r}
              </button>
            ))}
          </div>
          <input
            id="bk-reason"
            placeholder="Or type the treatment…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
          />
        </div>

        <div>
          <Label htmlFor="bk-notes">Notes for the doctor (optional)</Label>
          <textarea
            id="bk-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
          />
        </div>

        {error && <p role="alert" className="text-sm text-danger bg-danger/10 border border-danger/20 rounded-md px-3 py-2">{error}</p>}
        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? "Saving…" : editing ? "Save new time" : "Book appointment"}
        </Button>
      </form>
    </Modal>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import ScribbleCanvas, { type ScribbleCanvasHandle } from "@/components/ScribbleCanvas";
import { useToast } from "@/components/Toast";

type Extracted = {
  full_name?: string | null;
  phone?: string | null;
  age?: number | null;
  date_of_birth?: string | null;
  gender?: string | null;
  address?: string | null;
  chief_complaint?: string | null;
  appointment_date?: string | null;
  appointment_time?: string | null;
  doctor_name?: string | null;
  notes?: string | null;
  extraction_notes?: string | null;
};

type Added = { id: string; name: string; phone: string; booked: boolean };

const GENDERS = ["", "Male", "Female", "Other"];
const IDLE_MS = 1400; // pen-idle before auto-reading

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function localISO(dateStr: string, timeStr: string, addMinutes = 0) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0);
  dt.setMinutes(dt.getMinutes() + addMinutes);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}
function cleanPhone(p?: string | null) {
  return (p ?? "").replace(/\D/g, "");
}
function phoneValid(p?: string | null) {
  const d = cleanPhone(p);
  return d.length === 10 && /^[6-9]/.test(d);
}

export default function ScribblePage() {
  const canvasRef = useRef<ScribbleCanvasHandle>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const { toast } = useToast();

  const [doctors, setDoctors] = useState<any[]>([]);
  const [status, setStatus] = useState<"idle" | "reading" | "review">("idle");
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Added[]>([]);

  // Only shown when a write couldn't be added automatically (missing name or a
  // questionable phone) — the receptionist fixes it and taps Add.
  const [review, setReview] = useState<Extracted | null>(null);
  const [doctorId, setDoctorId] = useState("");
  const [engine, setEngine] = useState<"ai" | "offline" | null>(null);

  useEffect(() => {
    api.listDoctors().then(setDoctors).catch(() => setDoctors([]));
    return () => { if (idleTimer.current) clearTimeout(idleTimer.current); };
  }, []);

  const matchDoctor = useCallback((name?: string | null) => {
    if (!name) return "";
    const wanted = name.toLowerCase().replace(/^dr\.?\s*/, "").trim();
    const m = doctors.find((d) => {
      const dn = (d.name || "").toLowerCase();
      return dn.includes(wanted) || wanted.includes(dn.split(" ").pop() || " ");
    });
    return m?.id || "";
  }, [doctors]);

  async function bookIfPossible(patientId: string, data: Extracted, docId: string): Promise<boolean> {
    if (!(data.appointment_date && data.appointment_time && docId)) return false;
    try {
      await api.createAppointment({
        patient_id: patientId,
        doctor_id: docId,
        start_time: localISO(data.appointment_date, data.appointment_time),
        end_time: localISO(data.appointment_date, data.appointment_time, 30),
        reason: data.chief_complaint || data.notes || undefined,
      });
      return true;
    } catch {
      return false; // patient still added; appointment just didn't book
    }
  }

  async function addPatient(data: Extracted, docId: string) {
    const payload: Record<string, any> = { full_name: data.full_name, phone: cleanPhone(data.phone) };
    for (const k of ["gender", "address", "chief_complaint", "date_of_birth"] as const) {
      if (data[k]) payload[k] = data[k];
    }
    // The record stores a date of birth, not an age — so a read age was being
    // parsed and then dropped on the floor. Patients here report age, not DOB,
    // so approximate to the birth year (1 Jan) unless a real DOB was read.
    if (!payload.date_of_birth && data.age && data.age > 0) {
      payload.date_of_birth = `${new Date().getFullYear() - data.age}-01-01`;
    }
    const patient = await api.createPatient(payload);
    const booked = await bookIfPossible(patient.id, data, docId);
    setAdded((prev) => [{ id: patient.id, name: patient.full_name, phone: patient.phone, booked }, ...prev]);
    toast(booked ? `Added ${patient.full_name} + booked` : `Added ${patient.full_name}`, "success");
    canvasRef.current?.clear();
    setReview(null);
    setStatus("idle");
  }

  const recognize = useCallback(async () => {
    if (busy.current) return;
    const blob = await canvasRef.current?.toPngBlob();
    if (!blob) return;
    busy.current = true;
    setError(null);
    setStatus("reading");
    try {
      let data: Extracted;
      let offline = false;
      try {
        data = await api.readScribble(blob);
      } catch (serverErr: any) {
        // No AI key configured (or the AI call failed) — fall back to the
        // in-browser recogniser so Scribble still works with no key at all.
        const msg = String(serverErr?.message || "");
        const noKey = /configured|api key|anthropic/i.test(msg);
        const flat = canvasRef.current?.toFlatCanvas();
        if (!flat) throw serverErr;
        if (!noKey) console.warn("Scribble server error, using offline reader:", msg);
        const { recognizeLocally } = await import("@/lib/localOcr");
        const local = await recognizeLocally(flat);
        data = local as Extracted;
        offline = true;
      }

      const docId = matchDoctor(data.doctor_name);
      setEngine(offline ? "offline" : "ai");
      // The offline reader is less reliable, so it always goes through review.
      if (!offline && data.full_name && phoneValid(data.phone)) {
        setDoctorId(docId);
        await addPatient(data, docId);
      } else {
        setReview(data);
        setDoctorId(docId);
        setStatus("review");
      }
    } catch (e: any) {
      setError(e.message);
      setStatus("idle");
    } finally {
      busy.current = false;
    }
  }, [matchDoctor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced auto-read: fires once the pen has been still for a moment.
  const onStrokeEnd = useCallback(() => {
    if (status === "review") return; // don't clobber a pending correction
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => { recognize(); }, IDLE_MS);
  }, [recognize, status]);

  async function saveReview() {
    if (!review) return;
    if (!review.full_name || !cleanPhone(review.phone)) {
      setError("Name and phone are required.");
      return;
    }
    busy.current = true;
    try {
      await addPatient(review, doctorId);
    } catch (e: any) {
      setError(e.message);
    } finally {
      busy.current = false;
    }
  }

  async function undo(a: Added) {
    try {
      await api.deletePatient(a.id);
      setAdded((prev) => prev.filter((x) => x.id !== a.id));
      toast(`Removed ${a.name}`, "success");
    } catch (e: any) {
      toast(e.message || "Could not undo", "error");
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <div>
          <h2 className="font-display text-[1.75rem] md:text-[2rem] leading-tight font-semibold text-ink">Scribble</h2>
          <p className="text-sm text-muted">Write a patient like the diary — pause, and it&apos;s added automatically.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => canvasRef.current?.undo()} className="text-xs border border-line rounded-md px-3 py-1.5 text-ink hover:bg-paper">Undo stroke</button>
          <button onClick={() => { canvasRef.current?.clear(); setReview(null); setError(null); setStatus("idle"); }} className="text-xs border border-line rounded-md px-3 py-1.5 text-ink hover:bg-paper">Clear</button>
          <button onClick={() => recognize()} disabled={status === "reading"} className="text-xs bg-primary text-white rounded-md px-3 py-1.5 hover:bg-primaryDark disabled:opacity-60">
            {status === "reading" ? "Reading…" : "Add now"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* whiteboard */}
        <div className="lg:col-span-2">
          <div className="relative border border-line rounded-xl bg-white shadow-card overflow-hidden">
            {/* Guide labels for the four bands the offline reader crops
                independently. Purely visual — not part of the exported image. */}
            <div className="absolute inset-0 pointer-events-none z-10 flex flex-col text-[10px] font-medium uppercase tracking-wider text-muted/70">
              <div className="flex-1 border-b border-dashed border-line/70 flex items-start p-1.5">Name</div>
              <div className="flex-1 border-b border-dashed border-line/70 flex items-start p-1.5">Phone (digits only)</div>
              <div className="flex-1 border-b border-dashed border-line/70 flex items-start p-1.5">Age &amp; sex, e.g. 32y M</div>
              <div className="flex-1 flex items-start p-1.5">Reason for visit</div>
            </div>
            <ScribbleCanvas ref={canvasRef} onStrokeEnd={onStrokeEnd} className="h-[460px]" />
            {status === "reading" && (
              <div className="absolute top-3 right-3 z-20 text-xs bg-ink/80 text-white px-3 py-1.5 rounded-full animate-pulse">
                Reading your handwriting…
              </div>
            )}
          </div>
          <div className="flex items-center justify-between mt-2 flex-wrap gap-2">
            <p className="text-[11px] text-muted">
              Write in block letters, one item per band. Pause when done.
            </p>
            {engine && (
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${engine === "ai" ? "bg-clinical/10 text-clinical" : "bg-accent/10 text-accent"}`}>
                {engine === "ai" ? "AI reading" : "Offline reading (no API key needed)"}
              </span>
            )}
          </div>
          {error && <p className="text-sm text-danger mt-2">{error}</p>}
        </div>

        {/* side panel: review (only when needed) + running added list */}
        <div className="space-y-4">
          {status === "review" && review && (
            <div className="border-2 border-primary/30 bg-primary/5 rounded-xl p-4">
              <p className="text-sm font-medium text-ink mb-1">Quick check before adding</p>
              {review.extraction_notes && <p className="text-xs text-accent mb-2">⚠ {review.extraction_notes}</p>}
              <div className="space-y-2">
                <input value={review.full_name ?? ""} onChange={(e) => setReview({ ...review, full_name: e.target.value })} placeholder="Full name *" className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm bg-surface" />
                <input inputMode="tel" value={review.phone ?? ""} onChange={(e) => setReview({ ...review, phone: e.target.value })} placeholder="Phone *" className={`w-full min-w-0 border rounded-md px-3 py-2 text-sm bg-surface ${phoneValid(review.phone) ? "border-line" : "border-danger"}`} />
                {!phoneValid(review.phone) && cleanPhone(review.phone).length > 0 && (
                  <p className="text-xs text-danger">Phone should be 10 digits starting 6–9 — please confirm.</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <select value={review.gender ?? ""} onChange={(e) => setReview({ ...review, gender: e.target.value })} className="w-full min-w-0 border border-line rounded-md px-2 py-2 text-sm bg-surface">
                    {GENDERS.map((g) => <option key={g} value={g}>{g || "Gender"}</option>)}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    inputMode="numeric"
                    value={review.age ?? ""}
                    onChange={(e) => setReview({ ...review, age: e.target.value ? Number(e.target.value) : null })}
                    placeholder="Age"
                    className="w-full min-w-0 border border-line rounded-md px-2 py-2 text-sm bg-surface"
                  />
                </div>
                <input value={review.chief_complaint ?? ""} onChange={(e) => setReview({ ...review, chief_complaint: e.target.value })} placeholder="Complaint" className="w-full min-w-0 border border-line rounded-md px-2 py-2 text-sm bg-surface" />
                <button onClick={saveReview} disabled={!review.full_name || !cleanPhone(review.phone)} className="w-full bg-clinical text-white text-sm font-semibold py-2.5 rounded-md hover:bg-clinical/90 disabled:opacity-60">
                  Add to patients
                </button>
                <button onClick={() => { setReview(null); setStatus("idle"); canvasRef.current?.clear(); }} className="w-full text-xs text-muted hover:text-ink">Discard</button>
              </div>
            </div>
          )}

          <div className="border border-line rounded-xl bg-surface shadow-card p-4">
            <p className="text-sm font-medium text-ink mb-2">Added this session {added.length > 0 && <span className="text-muted">({added.length})</span>}</p>
            {added.length === 0 && <p className="text-xs text-muted">Nothing yet. Write a patient and pause.</p>}
            <div className="space-y-2 max-h-[360px] overflow-y-auto">
              {added.map((a) => (
                <div key={a.id} className="flex items-center gap-2 text-sm">
                  <div className="flex-1 min-w-0">
                    <Link href={`/patients/${a.id}`} className="text-ink font-medium hover:underline truncate block">{a.name}</Link>
                    <p className="text-muted text-xs">{a.phone}{a.booked ? " · booked" : ""}</p>
                  </div>
                  <button onClick={() => undo(a)} className="text-xs text-danger hover:underline shrink-0">Undo</button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

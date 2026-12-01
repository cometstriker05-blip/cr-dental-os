"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import SlideOver from "@/components/SlideOver";
import Modal from "@/components/Modal";
import StatusBadge, { statusLabel } from "@/components/StatusBadge";
import Avatar from "@/components/Avatar";
import BookingModal, { type BookingInitial } from "@/components/BookingModal";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { printDaySheet } from "@/lib/print";
import { getClinic } from "@/lib/clinic";
import PageHeader from "@/components/PageHeader";
import Segmented from "@/components/Segmented";
import { ChevronLeft, ChevronRight, MessageCircle, Phone, Plus, Printer } from "lucide-react";
import { useChannels } from "@/lib/channels";
import { Journey, StatusLegend } from "@/components/Status";
import { apptTone, sinceLabel } from "@/lib/status";
import { dateKey, dayLabel, formatDate, formatTime, phoneForLinks } from "@/lib/format";

const DAY_START = 8;   // 8 am
const DAY_END = 21;    // 9 pm
const PX_PER_MIN = 1.25;
const GRID_HEIGHT = (DAY_END - DAY_START) * 60 * PX_PER_MIN;

// What the front desk does next, by current status.
const NEXT_STEP: Record<string, { status: string; label: string } | undefined> = {
  scheduled: { status: "confirmed", label: "Mark confirmed" },
  confirmed: { status: "checked_in", label: "Check in" },
  checked_in: { status: "in_progress", label: "Start treatment" },
  in_progress: { status: "completed", label: "Complete visit" },
};

function addDays(d: Date, n: number) {
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
}

function minutesFromDayStart(iso: string) {
  const d = new Date(iso);
  return (d.getHours() - DAY_START) * 60 + d.getMinutes();
}

function reminderText(a: any) {
  const clinic = getClinic();
  const when = `${dayLabel(a.start_time).toLowerCase() === "today" ? "today" : formatDate(a.start_time)} at ${formatTime(a.start_time)}`;
  return `Hello ${a.patient_name || ""}, this is ${clinic.clinic_name} reminding you of your appointment${a.doctor_name ? ` with ${a.doctor_name}` : ""} ${when}. Please reply to confirm${clinic.phone ? `, or call ${clinic.phone} to reschedule` : ""}.`;
}

function NowLine({ scrollIntoView, dot }: { scrollIntoView?: boolean; dot?: boolean }) {
  const [now, setNow] = useState(new Date());
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  // Open today's calendar at the current time, not at 8 am, by scrolling the
  // calendar's own frame (scrolling the page would push the toolbar away).
  useEffect(() => {
    if (!scrollIntoView || !ref.current) return;
    const frame = ref.current.closest("[data-cal-scroll]") as HTMLElement | null;
    if (frame) frame.scrollTop = Math.max(0, ref.current.offsetTop - frame.clientHeight / 3);
  }, [scrollIntoView]);
  const mins = (now.getHours() - DAY_START) * 60 + now.getMinutes();
  if (mins < 0 || mins > (DAY_END - DAY_START) * 60) return null;
  return (
    <div ref={ref} className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: mins * PX_PER_MIN }}>
      <div className="h-[1.5px] bg-brand" />
      {dot && <div className="absolute -left-[3px] -top-[3px] w-[7px] h-[7px] rounded-full bg-brand" />}
    </div>
  );
}

function AppointmentsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { toast } = useToast();
  const channels = useChannels();

  const [day, setDay] = useState(() => {
    const d = params.get("date");
    if (d) {
      const [y, m, dd] = d.split("-").map(Number);
      if (y && m && dd) return new Date(y, m - 1, dd);
    }
    return new Date();
  });
  const [view, setView] = useState<"day" | "week">("day");
  const [doctorFilter, setDoctorFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [tick, setTick] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setTick(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [booking, setBooking] = useState<BookingInitial | null>(null);
  const [selected, setSelected] = useState<any | null>(null);
  const [cancelling, setCancelling] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const rangeStart = useMemo(() => {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    if (view === "week") d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
    return d;
  }, [day, view]);
  const rangeEnd = useMemo(() => addDays(rangeStart, view === "week" ? 7 : 1), [rangeStart, view]);

  const load = useCallback(async () => {
    try {
      const appts = await api.listAppointments({
        date_from: `${dateKey(rangeStart)}T00:00:00`,
        date_to: `${dateKey(rangeEnd)}T00:00:00`,
      });
      setAppointments(appts);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [rangeStart, rangeEnd]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.listDoctors().then(setDoctors).catch(() => {}); }, []);

  // Deep links: /appointments?new=1 (quick action) and ?open=<id> (from elsewhere).
  useEffect(() => {
    if (params.get("new") && doctors.length >= 0) {
      setBooking({});
      router.replace("/appointments");
    }
    const openId = params.get("open");
    if (openId) {
      api.getAppointment(openId).then(setSelected).catch(() => {});
      router.replace("/appointments");
    }
  }, [params, router]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleDoctors = doctorFilter === "all" ? doctors : doctors.filter((d) => d.id === doctorFilter);
  const filtered = appointments.filter((a) => doctorFilter === "all" || a.doctor_id === doctorFilter);
  const dayAppts = filtered.filter((a) => dateKey(new Date(a.start_time)) === dateKey(day));
  const offGrid = dayAppts.filter((a) => {
    const m = minutesFromDayStart(a.start_time);
    return m < 0 || m >= (DAY_END - DAY_START) * 60;
  });
  const counts = useMemo(() => {
    const active = dayAppts.filter((a) => a.status !== "cancelled");
    const by: Record<string, number> = {};
    for (const a of active) by[a.status] = (by[a.status] || 0) + 1;
    return by;
  }, [dayAppts]);

  async function setStatus(a: any, status: string, extra: Record<string, any> = {}) {
    setAppointments((prev) => prev.map((x) => (x.id === a.id ? { ...x, status } : x)));
    try {
      const updated = await api.updateAppointment(a.id, { status, ...extra });
      setSelected((cur: any) => (cur?.id === a.id ? updated : cur));
      toast(`${a.patient_name || "Appointment"}: ${statusLabel(status).toLowerCase()}`, "success");
    } catch (e: any) {
      toast(e.message, "error");
    }
    load();
  }

  async function sendReminder(channel: string) {
    if (!selected) return;
    try {
      const log = await api.sendAppointmentReminder(selected.id, channel);
      if (log.status === "sent") toast(`Reminder sent by ${channel === "email" ? "email" : channel === "sms" ? "SMS" : "WhatsApp"}`, "success");
      else toast(log.error || `Could not send ${channel} reminder`, "error");
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  function clickEmptySlot(e: React.MouseEvent<HTMLDivElement>, doctorId?: string) {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mins = Math.floor((e.clientY - rect.top) / PX_PER_MIN / 15) * 15;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), DAY_START, mins);
    setBooking({ start, doctorId });
  }

  const columns = visibleDoctors.length > 0 ? visibleDoctors : [{ id: "_none", name: "Appointments" }];
  const isToday = dateKey(day) === dateKey(new Date());

  return (
    <div>
      <PageHeader
        title="Appointments"
        actions={
          <Button onClick={() => setBooking({ start: isToday ? undefined : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10) })}>
            <Plus size={16} /> New appointment
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
          <Button variant="outline" onClick={() => setDay(new Date())} disabled={isToday && view === "day"}>Today</Button>
          <div className="flex items-center">
            <Button variant="ghost" size="icon" onClick={() => setDay((d) => addDays(d, view === "week" ? -7 : -1))} aria-label={view === "week" ? "Previous week" : "Previous day"}><ChevronLeft size={18} /></Button>
            <Button variant="ghost" size="icon" onClick={() => setDay((d) => addDays(d, view === "week" ? 7 : 1))} aria-label={view === "week" ? "Next week" : "Next day"}><ChevronRight size={18} /></Button>
          </div>
          <label className="relative flex items-center gap-2 min-w-0 cursor-pointer rounded-md px-1.5 h-8 hover:bg-ink/[0.04]">
            <span className="text-[15px] font-semibold text-ink truncate">
              {view === "day"
                ? day.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })
                : `${rangeStart.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} – ${addDays(rangeStart, 6).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`}
            </span>
            <input
              type="date"
              aria-label="Go to date"
              value={dateKey(day)}
              onChange={(e) => {
                const [y, m, d] = e.target.value.split("-").map(Number);
                if (y && m && d) setDay(new Date(y, m - 1, d));
              }}
              onClick={(e) => (e.currentTarget as any).showPicker?.()}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
          </label>
        </div>
        {/* On phones date and controls each get a fixed row, so neither the
            doctor filter arriving nor the web font swapping in can re-wrap
            the toolbar and push the calendar down. */}
        <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
          {doctors.length > 1 && (
            <select
              aria-label="Filter by doctor"
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              className="text-[13px] border rounded-md px-2.5 h-8 bg-surface text-ink"
            >
              <option value="all">All doctors</option>
              {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
          <Segmented label="Calendar view" value={view} onChange={setView} options={[["day", "Day"], ["week", "Week"]]} />
          <Button variant="outline" size="icon" title="Print day sheet" aria-label="Print day sheet" onClick={() => printDaySheet(day, dayAppts)}><Printer size={16} /></Button>
        </div>
      </div>

      {doctors.length === 0 && !loading && (
        <p className="text-sm text-ink mb-4 bg-warning/10 border border-warning/20 px-4 py-3 rounded-lg">
          No doctors yet. An admin needs to add one under <Link href="/staff" className="text-clinical underline">Staff</Link> before appointments can be booked.
        </p>
      )}
      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      {view === "day" && (
        <>
          <div className="mb-3">
            <StatusLegend counts={counts} active={statusFilter} onToggle={setStatusFilter} />
          </div>

          <div data-cal-scroll className="border border-line rounded-xl bg-surface overflow-auto max-h-[calc(100vh-15.5rem)] min-h-[420px] relative">
            <div className="flex min-w-fit">
              {/* Hour gutter */}
              <div className="w-16 shrink-0 border-r border-line sticky left-0 z-30 bg-surface">
                <div className="h-11 border-b border-line sticky top-0 bg-surface z-10" />
                <div className="relative" style={{ height: GRID_HEIGHT }}>
                  {Array.from({ length: DAY_END - DAY_START }, (_, i) => (
                    <div key={i} className="absolute right-2 text-2xs text-faint tabular-nums -translate-y-1/2" style={{ top: i * 60 * PX_PER_MIN }}>
                      {i === 0 ? "" : formatTime(new Date(2000, 0, 1, DAY_START + i))}
                    </div>
                  ))}
                </div>
              </div>

              {columns.map((doc, colIndex) => {
                const colAppts = dayAppts.filter((a) => doc.id === "_none" || a.doctor_id === doc.id);
                return (
                  <div key={doc.id} className="flex-1 min-w-[220px] border-r border-line last:border-r-0">
                    <div className="h-11 border-b border-line px-3 flex items-center gap-2 sticky top-0 z-20 bg-surface">
                      {doc.id !== "_none" && <Avatar name={doc.name} size={22} />}
                      <span className="text-[13px] font-medium text-ink truncate">{doc.name}</span>
                      <span className="ml-auto text-xs text-faint tabular-nums">{colAppts.filter((a) => a.status !== "cancelled").length || ""}</span>
                    </div>
                    <div
                      className="relative cursor-copy"
                      style={{
                        height: GRID_HEIGHT,
                        backgroundImage: `repeating-linear-gradient(to bottom, rgb(var(--color-line)) 0, rgb(var(--color-line)) 1px, transparent 1px, transparent ${30 * PX_PER_MIN}px, rgb(var(--color-line) / 0.45) ${30 * PX_PER_MIN}px, rgb(var(--color-line) / 0.45) ${30 * PX_PER_MIN + 1}px, transparent ${30 * PX_PER_MIN + 1}px, transparent ${60 * PX_PER_MIN}px)`,
                      }}
                      onClick={(e) => clickEmptySlot(e, doc.id === "_none" ? undefined : doc.id)}
                      title="Click an empty slot to book"
                    >
                      {isToday && <NowLine scrollIntoView={colIndex === 0} dot={colIndex === 0} />}
                      {colAppts.map((a) => {
                        const top = minutesFromDayStart(a.start_time);
                        if (top < 0 || top >= (DAY_END - DAY_START) * 60) return null;
                        const mins = Math.max(15, (new Date(a.end_time).getTime() - new Date(a.start_time).getTime()) / 60000);
                        const compact = mins < 45; // too short for two lines: name, time and treatment share one
                        const t = apptTone(a.status);
                        const Icon = t.icon;
                        const dimmed = statusFilter && a.status !== statusFilter;
                        const live = a.status === "in_progress";
                        return (
                          <button
                            key={a.id}
                            onClick={() => setSelected(a)}
                            className={`absolute left-1 right-1.5 z-10 rounded-md border border-l-4 px-2 text-left overflow-hidden hover:shadow-panel hover:z-30 transition-all ${t.soft} ${t.bar} ${compact ? "py-0" : "py-1"} ${dimmed ? "opacity-20 saturate-0" : ""} ${live ? "shadow-md" : ""}`}
                            style={{ top: top * PX_PER_MIN + 1, height: mins * PX_PER_MIN - 2 }}
                          >
                            <p className="flex items-center gap-1.5 text-xs leading-[1.1rem] min-w-0">
                              <Icon size={12} strokeWidth={2.4} className="shrink-0 opacity-80" aria-hidden />
                              <span className="font-semibold truncate">{a.patient_name || "Patient"}</span>
                              <span className="opacity-60 tabular-nums shrink-0">{formatTime(a.start_time)}</span>
                              {compact && a.reason && <span className="opacity-60 truncate">{"·"} {a.reason}</span>}
                              {a.status === "checked_in" && a.checked_in_at && (
                                <span className="ml-auto shrink-0 rounded-full bg-amber-500 text-white px-1.5 text-[10px] font-semibold tabular-nums" title="Waiting for">{sinceLabel(a.checked_in_at, tick)}</span>
                              )}
                              {live && <span className="ml-auto shrink-0 w-1.5 h-1.5 rounded-full bg-white pulse-dot text-white" title="In the chair now" />}
                              {a.no_show_risk_score > 0.6 && ["scheduled", "confirmed"].includes(a.status) && <span title="High no-show risk" className="ml-auto shrink-0 w-1.5 h-1.5 rounded-full bg-rose-500" />}
                            </p>
                            {!compact && <p className="text-xs opacity-70 truncate leading-4 pl-[18px]">{a.reason || "Appointment"}</p>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {offGrid.length > 0 && (
            <div className="mt-4">
              <p className="text-xs text-muted mb-2">Outside clinic hours</p>
              <div className="border border-line rounded-xl bg-surface divide-y divide-line">
                {offGrid.map((a) => (
                  <button key={a.id} onClick={() => setSelected(a)} className="w-full text-left px-5 py-3 flex items-center justify-between text-sm hover:bg-paper">
                    <span className="text-ink font-medium">{formatTime(a.start_time)} · {a.patient_name}</span>
                    <StatusBadge kind="appointment" status={a.status} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {view === "week" && (
        <div className="grid gap-3 md:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDays(rangeStart, i);
            const list = filtered.filter((a) => dateKey(new Date(a.start_time)) === dateKey(d) && a.status !== "cancelled");
            const today = dateKey(d) === dateKey(new Date());
            return (
              <div key={i} className={`border rounded-xl bg-surface min-h-[10rem] ${today ? "border-clinical/45" : "border-line"}`}>
                <button
                  onClick={() => { setDay(d); setView("day"); }}
                  className="w-full px-3 py-2 border-b border-line text-left hover:bg-paper"
                >
                  <p className={`text-xs ${today ? "text-clinical font-semibold" : "text-muted"}`}>
                    {d.toLocaleDateString("en-IN", { weekday: "short" })}
                  </p>
                  <p className="text-lg font-semibold text-ink tabular-nums">{d.getDate()}</p>
                </button>
                <div className="p-1.5 space-y-1">
                  {list.length === 0 && <p className="text-xs text-faint px-1.5 py-1">Free</p>}
                  {list.map((a) => (
                    <button key={a.id} onClick={() => setSelected(a)}
                      className={`w-full text-left rounded-md border border-l-4 px-2 py-1 ${apptTone(a.status).soft} ${apptTone(a.status).bar} ${statusFilter && a.status !== statusFilter ? "opacity-20 saturate-0" : ""}`}>
                      <p className="text-xs font-semibold truncate">{a.patient_name}</p>
                      <p className="text-xs opacity-60 tabular-nums">{formatTime(a.start_time)}</p>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BookingModal
        open={!!booking}
        onClose={() => setBooking(null)}
        doctors={doctors}
        initial={booking || undefined}
        onSaved={(appt) => {
          toast(booking?.appointment ? "Appointment moved" : `Booked ${appt.patient_name || ""} at ${formatTime(appt.start_time)}`, "success");
          setBooking(null);
          setSelected(null);
          const d = new Date(appt.start_time);
          if (dateKey(d) !== dateKey(day)) setDay(d);
          else load();
        }}
      />

      <SlideOver
        open={!!selected}
        onClose={() => setSelected(null)}
        title="Appointment"
        footer={
          selected && NEXT_STEP[selected.status] ? (
            <Button className="flex-1" onClick={() => setStatus(selected, NEXT_STEP[selected.status]!.status)}>
              {NEXT_STEP[selected.status]!.label}
            </Button>
          ) : selected?.status === "completed" && selected.invoice_id ? (
            <Button asChild variant="outline" className="flex-1">
              <Link href={`/billing?invoice=${selected.invoice_id}`}>{selected.invoice_status === "paid" ? "View paid invoice" : "View invoice and take payment"}</Link>
            </Button>
          ) : selected?.status === "completed" ? (
            <Button asChild className="flex-1">
              <Link href={`/billing?new=1&patient=${selected.patient_id}&appointment=${selected.id}`}>Create invoice</Link>
            </Button>
          ) : undefined
        }
      >
        {selected && (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <Avatar name={selected.patient_name} size={40} />
              <div className="min-w-0">
                <Link href={`/patients/${selected.patient_id}`} className="font-semibold text-ink hover:underline underline-offset-2 truncate block">
                  {selected.patient_name || "Patient"}
                </Link>
                <p className="text-xs text-muted">{selected.patient_phone}</p>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-paper/60 px-2 pt-3 pb-2">
              <Journey status={selected.status} onStep={(s) => setStatus(selected, s)} />
              {(selected.status === "cancelled" || selected.status === "no_show") && (
                <p className={`text-center text-xs font-medium mt-2 ${apptTone(selected.status).text}`}>{apptTone(selected.status).label}</p>
              )}
            </div>

            {selected.patient_phone && (
              <div className="grid grid-cols-2 gap-2">
                <Button asChild variant="outline"><a href={`tel:+${phoneForLinks(selected.patient_phone)}`}><Phone size={15} /> Call</a></Button>
                <Button asChild variant="outline">
                  <a href={`https://wa.me/${phoneForLinks(selected.patient_phone)}?text=${encodeURIComponent(reminderText(selected))}`} target="_blank" rel="noreferrer">
                    <MessageCircle size={15} /> WhatsApp reminder
                  </a>
                </Button>
              </div>
            )}

            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-muted">When</dt>
                <dd className="text-ink">{dayLabel(selected.start_time)}, {formatTime(selected.start_time)}–{formatTime(selected.end_time)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Doctor</dt>
                <dd className="text-ink">{selected.doctor_name || "Not set"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Treatment</dt>
                <dd className="text-ink">{selected.reason || "Not set"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Status</dt>
                <dd><StatusBadge kind="appointment" status={selected.status} /></dd>
              </div>
            </dl>

            {selected.notes && (
              <div>
                <p className="text-xs text-muted mb-1">Notes</p>
                <p className="text-sm text-ink whitespace-pre-wrap">{selected.notes}</p>
              </div>
            )}
            {selected.cancellation_reason && (
              <div>
                <p className="text-xs text-muted mb-1">Cancellation reason</p>
                <p className="text-sm text-ink">{selected.cancellation_reason}</p>
              </div>
            )}

            {!["cancelled", "completed", "no_show"].includes(selected.status) && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setBooking({ appointment: selected })}>Reschedule</Button>
                {["scheduled", "confirmed"].includes(selected.status) && (
                  <Button variant="outline" size="sm" onClick={() => setStatus(selected, "no_show")}>Mark no-show</Button>
                )}
                <Button variant="destructive" size="sm" onClick={() => { setCancelling(selected); setCancelReason(""); }}>Cancel</Button>
              </div>
            )}
            {["cancelled", "no_show"].includes(selected.status) && (
              <Button variant="outline" size="sm" onClick={() => setBooking({ patient: { id: selected.patient_id, full_name: selected.patient_name, phone: selected.patient_phone }, doctorId: selected.doctor_id })}>
                Book again
              </Button>
            )}

            {["twilio_whatsapp", "twilio_sms", "smtp"].some((c) => channels.has(c)) && !["cancelled", "completed"].includes(selected.status) && (
              <div>
                <p className="text-xs text-muted mb-2">Send a reminder automatically</p>
                <div className="flex gap-2">
                  {channels.has("twilio_whatsapp") && <Button variant="outline" size="sm" className="flex-1" onClick={() => sendReminder("whatsapp")}>WhatsApp</Button>}
                  {channels.has("twilio_sms") && <Button variant="outline" size="sm" className="flex-1" onClick={() => sendReminder("sms")}>SMS</Button>}
                  {channels.has("smtp") && <Button variant="outline" size="sm" className="flex-1" onClick={() => sendReminder("email")}>Email</Button>}
                </div>
              </div>
            )}
          </div>
        )}
      </SlideOver>

      <Modal
        open={!!cancelling}
        onClose={() => setCancelling(null)}
        title={`Cancel ${cancelling?.patient_name || "appointment"}?`}
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelling(null)}>Keep it</Button>
            <Button
              variant="destructive"
              onClick={async () => {
                await setStatus(cancelling, "cancelled", { cancellation_reason: cancelReason.trim() || null });
                setCancelling(null);
              }}
            >
              Cancel appointment
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted mb-3">
          {cancelling && `${dayLabel(cancelling.start_time)}, ${formatTime(cancelling.start_time)} with ${cancelling.doctor_name || "the doctor"}. The slot frees up immediately.`}
        </p>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {["Patient requested", "Patient unwell", "Doctor unavailable", "Rescheduling"].map((r) => (
            <button key={r} type="button" onClick={() => setCancelReason(r)}
              className={`px-2.5 h-7 rounded-md border text-xs ${cancelReason === r ? "border-clinical/40 bg-clinical/[0.08] text-clinical" : "border-line text-muted hover:text-ink hover:border-lineStrong"}`}>
              {r}
            </button>
          ))}
        </div>
        <input placeholder="Reason (optional)" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)}
          className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
      </Modal>
    </div>
  );
}

export default function AppointmentsPage() {
  return (
    <Suspense>
      <AppointmentsInner />
    </Suspense>
  );
}

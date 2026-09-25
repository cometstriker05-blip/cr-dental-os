"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, Plus } from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import EmptyState from "@/components/EmptyState";
import Modal from "@/components/Modal";
import { RowsSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { dateKey, formatDate } from "@/lib/format";

const STATUSES = [
  ["present", "Present"],
  ["half_day", "Half day"],
  ["absent", "Absent"],
  ["on_leave", "Leave"],
] as const;
const TONE: Record<string, string> = {
  present: "bg-success text-white",
  half_day: "bg-warning text-white",
  absent: "bg-danger text-white",
  on_leave: "bg-ink/70 text-white",
};
const input = "w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink";

export default function AttendancePage() {
  const { toast } = useToast();
  const [me, setMe] = useState<any>(null);
  const [day, setDay] = useState(dateKey(new Date()));
  const [roster, setRoster] = useState<any[] | null>(null);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [requesting, setRequesting] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ start_date: "", end_date: "", reason: "" });

  const load = useCallback(async () => {
    try {
      const [r, l] = await Promise.all([api.attendanceRoster(day), api.listLeave()]);
      setRoster(r.staff);
      setLeaves(l);
    } catch (e: any) {
      toast(e.message, "error");
      setRoster([]);
    }
  }, [day, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.me().then(setMe).catch(() => {}); }, []);

  const canMark = me && ["admin", "receptionist"].includes(me.role);
  const isAdmin = me?.role === "admin";
  const marked = (roster || []).filter((r) => r.status).length;

  async function mark(userId: string, status: string) {
    setRoster((prev) => (prev || []).map((r) => (r.user_id === userId ? { ...r, status } : r)));
    try {
      await api.recordAttendance({ user_id: userId, date: day, status });
      load();
    } catch (e: any) {
      toast(e.message, "error");
      load();
    }
  }

  async function markAllPresent() {
    const pending = (roster || []).filter((r) => !r.status);
    for (const r of pending) await api.recordAttendance({ user_id: r.user_id, date: day, status: "present" }).catch(() => {});
    toast(`${pending.length} marked present`, "success");
    load();
  }

  async function submitLeave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.requestLeave({ ...leaveForm, reason: leaveForm.reason.trim() || null });
      toast("Leave request sent", "success");
      setRequesting(false);
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function review(id: string, status: string) {
    try {
      await api.reviewLeave(id, status);
      toast(`Leave ${status}`, "success");
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  const pendingLeaves = leaves.filter((l) => l.status === "pending");

  return (
    <div>
      <PageHeader
        eyebrow="Team"
        title="Attendance & leave"
        description={roster ? `${marked} of ${roster.length} marked for ${formatDate(day)}` : "Loading…"}
        actions={
          <>
            <input type="date" aria-label="Day" value={day} max={dateKey(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)}
              className="border border-line rounded-lg px-3 h-9 bg-surface text-ink font-mono text-xs" />
            <Button variant="outline" onClick={() => { setLeaveForm({ start_date: dateKey(new Date()), end_date: dateKey(new Date()), reason: "" }); setRequesting(true); }}>
              <Plus size={16} /> Request leave
            </Button>
            {canMark && roster && marked < roster.length && <Button onClick={markAllPresent}>Mark everyone else present</Button>}
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 border border-line rounded-xl bg-surface overflow-x-auto">
          {roster === null ? <RowsSkeleton rows={5} /> : roster.length === 0 ? (
            <EmptyState icon={CalendarCheck} title="No active staff" />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-[0.1em] text-muted border-b border-line">
                  <th className="px-5 py-3 font-medium">Staff</th>
                  <th className="px-3 py-3 font-medium">{day === dateKey(new Date()) ? "Today" : formatDate(day)}</th>
                  <th className="px-5 py-3 font-medium text-right whitespace-nowrap">This month (P · ½ · A · L)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {roster.map((r) => (
                  <tr key={r.user_id}>
                    <td className="px-5 py-3">
                      <p className="text-ink font-medium whitespace-nowrap">{r.name}</p>
                      <p className="text-xs text-muted capitalize">{r.role}</p>
                    </td>
                    <td className="px-3 py-3">
                      {canMark ? (
                        <div className="inline-flex rounded-lg bg-ink/[0.05] p-0.5" role="radiogroup" aria-label={`Attendance for ${r.name}`}>
                          {STATUSES.map(([v, label]) => (
                            <button key={v} role="radio" aria-checked={r.status === v} onClick={() => mark(r.user_id, v)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${r.status === v ? TONE[v] : "text-muted hover:text-ink"}`}>
                              {label}
                            </button>
                          ))}
                        </div>
                      ) : r.status ? <StatusBadge status={r.status} /> : <span className="text-xs text-muted">Not marked</span>}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-muted whitespace-nowrap">
                      <span className="text-success">{r.month.present}</span> · {r.month.half_day} · <span className={r.month.absent ? "text-danger" : ""}>{r.month.absent}</span> · {r.month.on_leave}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="border border-line rounded-xl bg-surface self-start">
          <div className="px-5 py-4 border-b border-line flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">{isAdmin ? "Leave requests" : "My leave"}</h2>
            {isAdmin && pendingLeaves.length > 0 && <span className="font-mono text-xs text-warning">{pendingLeaves.length} pending</span>}
          </div>
          {leaves.length === 0 ? (
            <EmptyState compact title="No leave requests">Requests appear here for approval.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {leaves.map((l) => (
                <li key={l.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm text-ink font-medium truncate">{l.user_name || "Staff"}</p>
                    <StatusBadge status={l.status} />
                  </div>
                  <p className="text-xs text-muted">
                    {formatDate(l.start_date)}{l.end_date !== l.start_date ? ` – ${formatDate(l.end_date)}` : ""}{l.reason ? ` · ${l.reason}` : ""}
                  </p>
                  {isAdmin && l.status === "pending" && (
                    <div className="flex gap-2 mt-2">
                      <Button size="sm" onClick={() => review(l.id, "approved")}>Approve</Button>
                      <Button size="sm" variant="outline" onClick={() => review(l.id, "rejected")}>Decline</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Modal open={requesting} onClose={() => setRequesting(false)} title="Request leave">
        <form onSubmit={submitLeave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="lv-from">From</Label><input id="lv-from" type="date" required value={leaveForm.start_date} onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })} className={input} /></div>
            <div><Label htmlFor="lv-to">To</Label><input id="lv-to" type="date" required min={leaveForm.start_date} value={leaveForm.end_date} onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })} className={input} /></div>
          </div>
          <div><Label htmlFor="lv-reason">Reason</Label><input id="lv-reason" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} className={input} /></div>
          <Button type="submit" className="w-full">Send request</Button>
        </form>
      </Modal>
    </div>
  );
}

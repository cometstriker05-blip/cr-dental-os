"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";

export default function HrPage() {
  const [staff, setStaff] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [leave, setLeave] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    try {
      const [s, a, l] = await Promise.all([api.listStaff(), api.listAttendance(), api.listLeave()]);
      setStaff(s);
      setAttendance(a);
      setLeave(l);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => { loadAll(); }, []);

  async function markPresent(userId: string) {
    try {
      await api.recordAttendance({ user_id: userId, date: new Date().toISOString().slice(0, 10), status: "present" });
      loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function reviewLeave(id: string, status: string) {
    await api.reviewLeave(id, status);
    loadAll();
  }

  const staffName = (id: string) => staff.find((s) => s.id === id)?.name || "Unknown";
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div>
      <h2 className="font-display text-[1.75rem] md:text-[2rem] leading-tight font-semibold text-ink mb-1">Attendance &amp; Leave</h2>
      <p className="text-sm text-muted mb-6">Attendance and leave management.</p>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <h3 className="text-sm font-medium text-ink mb-3">Mark today's attendance</h3>
          <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
            {staff.map((s) => {
              const marked = attendance.find((a) => a.user_id === s.id && a.date === today);
              return (
                <div key={s.id} className="px-5 py-3 flex items-center justify-between text-sm">
                  <span className="text-ink">{s.name}</span>
                  {marked ? (
                    <StatusBadge status={marked.status} />
                  ) : (
                    <button onClick={() => markPresent(s.id)} className="text-xs text-clinical hover:underline">
                      Mark present
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <h3 className="text-sm font-medium text-ink mb-3">Leave requests</h3>
          <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
            {leave.length === 0 && <p className="px-5 py-4 text-sm text-muted">No leave requests.</p>}
            {leave.map((l) => (
              <div key={l.id} className="px-5 py-3 text-sm">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-ink">{staffName(l.user_id)}</span>
                  <StatusBadge status={l.status} />
                </div>
                <p className="text-muted text-xs mb-2">{l.start_date} → {l.end_date} · {l.reason || "No reason given"}</p>
                {l.status === "pending" && (
                  <div className="flex gap-2">
                    <button onClick={() => reviewLeave(l.id, "approved")} className="text-xs text-success hover:underline">Approve</button>
                    <button onClick={() => reviewLeave(l.id, "rejected")} className="text-xs text-danger hover:underline">Reject</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

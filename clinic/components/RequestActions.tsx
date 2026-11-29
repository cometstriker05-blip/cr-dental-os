"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { confirmAppt, messagePatient, resendForm, setStatus, suggestTime, takenSlots } from "@/app/(staff)/actions";
import { Dialog, useAction } from "./client";
import { Button, buttonClass, cx } from "./ui";
import { addDays, fmtTime } from "@/lib/time";

export function RequestActions({ id, patientId, status, formToken, date, slots, today }: { id: number; patientId: number; status: string; formToken: string | null; date: string; slots: string[]; today: string }) {
  const { run, pending } = useAction();
  const [dlg, setDlg] = useState<null | "move" | "msg">(null);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "requested" ? (
        <>
          <Button variant="brand" disabled={pending} onClick={() => run(() => confirmAppt(id))}>Confirm</Button>
          <Button disabled={pending} onClick={() => setDlg("move")}>Suggest another time</Button>
          <Button disabled={pending} onClick={() => setDlg("msg")}>Message</Button>
        </>
      ) : (
        <>
          <Link href={`/f/${formToken}?desk=1`} className={buttonClass("secondary")}>Fill details for them</Link>
          <Button disabled={pending} onClick={() => run(() => resendForm(id))}>Send form again</Button>
          <Button disabled={pending} onClick={() => setDlg("msg")}>Message</Button>
        </>
      )}
      <Button variant="ghost" className="text-muted" disabled={pending} onClick={() => run(() => setStatus(id, "cancelled"), () => {})}>Cancel booking</Button>

      {dlg === "move" && <MoveDialog id={id} date={date} slots={slots} today={today} onClose={() => setDlg(null)} />}
      {dlg === "msg" && <MessageDialog patientId={patientId} onClose={() => setDlg(null)} />}
    </div>
  );
}

function MoveDialog({ id, date: initial, slots, today, onClose }: { id: number; date: string; slots: string[]; today: string; onClose: () => void }) {
  const { run, pending } = useAction();
  const [date, setDate] = useState(initial < today ? today : initial);
  const [time, setTime] = useState("");
  const [taken, setTaken] = useState<string[]>([]);
  useEffect(() => { setTime(""); takenSlots(date).then(setTaken); }, [date]);
  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(today, n));
  return (
    <Dialog open onClose={onClose} title="Suggest another time"
      footer={<Button variant="primary" disabled={!time || pending} onClick={() => run(() => suggestTime(id, date, time), onClose)}>Send on WhatsApp</Button>}>
      <p className="text-[13px] text-muted mb-3">They get the new time with a "Yes, that works" button. Tapping it confirms the booking by itself.</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {days.map((d, i) => (
          <button key={d} onClick={() => setDate(d)} className={cx("shrink-0 h-9 px-3 rounded-lg border text-[13px] font-medium", date === d ? "bg-brand text-white border-brand" : "border-line-strong hover:bg-sunken")}>
            {i === 0 ? "Today" : i === 1 ? "Tomorrow" : new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", timeZone: "UTC" })}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-1.5 mt-3">
        {slots.filter((t) => !taken.includes(t)).map((t) => (
          <button key={t} onClick={() => setTime(t)} className={cx("h-9 rounded-lg border text-[13px] tnum font-medium", time === t ? "bg-brand text-white border-brand" : "border-line-strong hover:bg-sunken")}>{fmtTime(t)}</button>
        ))}
      </div>
    </Dialog>
  );
}

const QUICK = ["Please bring any old X-rays or prescriptions you have.", "Please come 10 minutes early to fill a short form.", "Please have a light meal before you come."];

export function MessageDialog({ patientId, onClose }: { patientId: number; onClose: () => void }) {
  const { run, pending } = useAction();
  const [text, setText] = useState("");
  return (
    <Dialog open onClose={onClose} title="Message on WhatsApp"
      footer={<Button variant="primary" disabled={!text.trim() || pending} onClick={() => run(() => messagePatient(patientId, text), onClose)}>Send</Button>}>
      <textarea className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" />
      <div className="flex flex-col gap-1.5 mt-3">
        {QUICK.map((q) => <button key={q} onClick={() => setText(q)} className="text-left text-[13px] text-ink-2 px-3 py-2 rounded-lg border border-line hover:bg-sunken">{q}</button>)}
      </div>
    </Dialog>
  );
}

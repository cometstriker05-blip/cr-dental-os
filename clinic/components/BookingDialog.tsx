"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Check } from "lucide-react";
import { createBooking, findByPhone, takenSlots } from "@/app/(staff)/actions";
import { Choice, Dialog, useAction } from "./client";
import { Button, Field, cx } from "./ui";
import { addDays, fmtTime } from "@/lib/time";

const REASONS = ["Consultation", "Tooth pain", "Scaling", "Filling", "Root canal", "Extraction", "Crown", "Braces review", "Follow-up"];

type Match = { id: number; name: string; age: number | null; opNo: string | null; hasDetails: boolean };

export function BookingButton({ today, slots, size = "md", label = "New booking", phone }: { today: string; slots: string[]; size?: "sm" | "md"; label?: string; phone?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" size={size} onClick={() => setOpen(true)}><CalendarPlus size={16} />{label}</Button>
      {open && <BookingDialog today={today} slots={slots} initialPhone={phone} onClose={() => setOpen(false)} />}
    </>
  );
}

function BookingDialog({ today, slots, onClose, initialPhone = "" }: { today: string; slots: string[]; onClose: () => void; initialPhone?: string }) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [phone, setPhone] = useState(initialPhone);
  const [name, setName] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [picked, setPicked] = useState<Match | null>(null);
  const [reason, setReason] = useState("Consultation");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [taken, setTaken] = useState<string[]>([]);

  useEffect(() => {
    const digits = phone.replace(/\D/g, "");
    setPicked(null);
    if (digits.length < 10) { setMatches([]); return; }
    findByPhone(digits).then((m) => { setMatches(m); if (m.length === 1) { setPicked(m[0]); setName(m[0].name); } });
  }, [phone]);

  useEffect(() => { setTime(""); takenSlots(date).then(setTaken); }, [date]);

  const nowHm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const free = slots.filter((t) => !taken.includes(t) && (date !== today || t > nowHm));
  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(today, n));
  const known = picked?.hasDetails;

  const submit = (mode: "form" | "desk") =>
    run(() => createBooking({ phone, name, patientId: picked?.id ?? null, reason, date, time, mode }), (r: any) => {
      onClose();
      if (mode === "desk" && r.formToken) router.push(`/f/${r.formToken}?desk=1`);
    });

  return (
    <Dialog open onClose={onClose} title="New booking" wide
      footer={known ? (
        <Button variant="primary" disabled={pending || !time} onClick={() => submit("form")}>Book and confirm on WhatsApp</Button>
      ) : (
        <>
          <Button disabled={pending || !time} onClick={() => submit("desk")}>Fill details for them</Button>
          <Button variant="primary" disabled={pending || !time} onClick={() => submit("form")}>Book and send form</Button>
        </>
      )}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Mobile number">
          <input className="input tnum" inputMode="tel" autoComplete="off" placeholder="98400 12345" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Patient's name">
          <input className="input" value={name} onChange={(e) => { setName(e.target.value); if (picked && e.target.value !== picked.name) setPicked(null); }} placeholder="As they say it on the call" />
        </Field>
      </div>

      {matches.length > 0 && (
        <div className="mt-3 rounded-xl border border-line divide-y divide-line">
          {matches.map((m) => (
            <button key={m.id} type="button" onClick={() => { setPicked(m); setName(m.name); }}
              className={cx("w-full flex items-center gap-3 px-3.5 py-2.5 text-left", picked?.id === m.id ? "bg-brand-soft" : "hover:bg-sunken")}>
              <span className={cx("h-4 w-4 rounded-full border grid place-items-center", picked?.id === m.id ? "bg-brand border-brand text-white" : "border-line-strong")}>{picked?.id === m.id && <Check size={11} strokeWidth={3} />}</span>
              <span className="flex-1 text-[13.5px]"><b className="font-medium">{m.name}</b>{m.age != null && <span className="text-muted"> · {m.age} yrs</span>}{m.opNo && <span className="text-muted"> · {m.opNo}</span>}</span>
              <span className="text-xs text-muted">{m.hasDetails ? "Details on file" : "No details yet"}</span>
            </button>
          ))}
          <button type="button" onClick={() => { setPicked(null); setName(""); }} className={cx("w-full px-3.5 py-2.5 text-left text-[13.5px]", !picked ? "bg-brand-soft" : "hover:bg-sunken text-muted")}>Someone else on this number</button>
        </div>
      )}

      <div className="mt-5"><Field label="Reason"><span /></Field>
        <div className="mt-1.5"><Choice size="sm" value={reason} onChange={setReason} options={REASONS.map((r) => ({ value: r, label: r }))} /></div>
      </div>

      <div className="mt-5">
        <p className="text-[13px] font-medium text-ink-2 mb-1.5">Day</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          {days.map((d, i) => {
            const dt = new Date(d + "T00:00:00Z");
            return (
              <button key={d} type="button" onClick={() => setDate(d)} aria-pressed={date === d}
                className={cx("shrink-0 w-[58px] h-[58px] rounded-xl border flex flex-col items-center justify-center",
                  date === d ? "bg-brand text-white border-brand" : "border-line-strong hover:bg-sunken")}>
                <span className={cx("text-[11px]", date === d ? "text-white/80" : "text-muted")}>{i === 0 ? "Today" : i === 1 ? "Tmrw" : dt.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" })}</span>
                <span className="text-[17px] font-semibold tnum leading-tight">{dt.getUTCDate()}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4">
        <p className="text-[13px] font-medium text-ink-2 mb-1.5">Free times</p>
        {free.length === 0 ? <p className="text-[13px] text-muted">No free times left this day.</p> : (
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
            {free.map((t) => (
              <button key={t} type="button" onClick={() => setTime(t)} aria-pressed={time === t}
                className={cx("h-9 rounded-lg border text-[13px] tnum font-medium", time === t ? "bg-brand text-white border-brand" : "border-line-strong text-ink-2 hover:bg-sunken")}>
                {fmtTime(t).replace(" ", " ")}
              </button>
            ))}
          </div>
        )}
      </div>

      <p className="text-xs text-muted mt-5">
        {known ? "This patient's details are on file, so the booking is confirmed straight away."
          : "They get a WhatsApp message with a short form. The booking shows in Requests once they fill it, for you to confirm."}
      </p>
    </Dialog>
  );
}

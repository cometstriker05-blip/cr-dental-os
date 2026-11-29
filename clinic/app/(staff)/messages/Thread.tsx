"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Check, CheckCheck, ExternalLink, SendHorizontal } from "lucide-react";
import { useAction } from "@/components/client";
import { cx } from "@/components/ui";
import { messagePatient } from "../actions";
import { tapAsPatient, typeAsPatient } from "./actions";

type M = { id: number; dir: string; body: string; at: string; day: string; link: string | null; linkLabel?: string; docName: string | null; docUrl: string | null; buttons: { id: string; title: string }[] | null; tapped?: string; status: string; error: string | null };

export function Thread({ phone, name, patientId, messages, simulated }: { phone: string; name: string; patientId: number | null; messages: M[]; simulated: boolean }) {
  const { run, pending } = useAction();
  const [text, setText] = useState("");
  const [asPatient, setAsPatient] = useState(false);

  const send = () => {
    if (!text.trim()) return;
    const t = text;
    setText("");
    if (asPatient) run(() => typeAsPatient(phone, t));
    else if (patientId) run(() => messagePatient(patientId, t));
  };

  let lastDay = "";
  return (
    <div className="flex flex-col min-h-[560px] max-h-[70dvh]">
      <div className="flex items-center gap-3 px-4 h-14 border-b border-line">
        <Link href="/messages?p=" className="md:hidden text-muted" aria-label="Back"><ArrowLeft size={18} /></Link>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{name}</p>
          <p className="text-xs text-muted tnum">+91 {phone.slice(0, 5)} {phone.slice(5)}</p>
        </div>
        {patientId && <Link href={`/patients/${patientId}`} className="text-[13px] text-brand font-medium hover:underline">Patient record</Link>}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-1.5 bg-[#efeae2]">
        {messages.map((m) => {
          const showDay = m.day !== lastDay;
          lastDay = m.day;
          return (
            <div key={m.id} className="contents">
              {showDay && <p className="self-center text-[11.5px] text-[#54656f] bg-white/85 rounded-md px-2.5 py-0.5 my-2 shadow-sm">{m.day}</p>}
              {m.dir === "event" ? (
                <p className="self-center text-[12px] text-[#54656f] bg-[#fff8c5] rounded-md px-3 py-1 my-1">{m.body}</p>
              ) : (
                <div className={cx("max-w-[82%] rounded-lg px-2.5 pt-1.5 pb-1 text-[14px] shadow-[0_1px_0.5px_rgb(0_0_0/0.13)]",
                  m.dir === "out" ? "self-end bg-[#d9fdd3] rounded-tr-sm" : "self-start bg-white rounded-tl-sm")}>
                  {m.docName && (
                    <a href={m.docUrl ?? "#"} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 bg-black/[0.05] rounded-md px-2.5 py-2 mb-1.5 hover:bg-black/[0.08]">
                      <span className="h-9 w-7 rounded-sm bg-[#e5483f] text-white text-[9px] font-bold grid place-items-center">PDF</span>
                      <span className="text-[13px] font-medium leading-tight">{m.docName}</span>
                    </a>
                  )}
                  <p className="whitespace-pre-line leading-[1.4]">{m.body}</p>
                  <p className="flex items-center justify-end gap-1 text-[10.5px] text-[#667781] mt-0.5 tnum">
                    {m.at}
                    {m.dir === "out" && (m.status === "failed" ? <span className="text-red font-medium" title={m.error ?? ""}>Not sent</span> : m.status === "read" ? <CheckCheck size={13} className="text-[#53bdeb]" /> : m.status === "delivered" ? <CheckCheck size={13} /> : <Check size={13} />)}
                  </p>
                  {m.link && (
                    <a href={m.link} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 border-t border-black/10 -mx-2.5 mt-1 pt-2 pb-1 text-[#027eb5] font-medium text-[14px]">
                      <ExternalLink size={14} />{m.linkLabel || "Open"}
                    </a>
                  )}
                  {m.buttons?.map((b) => (
                    <button key={b.id} disabled={!simulated || !!m.tapped || pending} onClick={() => run(() => tapAsPatient(m.id, b.id))}
                      className={cx("w-full border-t border-black/10 -mx-2.5 px-2.5 mt-1 pt-2 pb-1 text-[14px] font-medium block", m.tapped === b.id ? "text-[#54656f]" : "text-[#027eb5]", simulated && !m.tapped && "hover:bg-black/[0.03]")}
                      style={{ width: "calc(100% + 20px)" }}>
                      {b.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="border-t border-line p-2.5 flex items-center gap-2 bg-surface">
        {simulated && (
          <button type="button" onClick={() => setAsPatient((x) => !x)} aria-pressed={asPatient}
            className={cx("h-10 px-2.5 rounded-lg text-[12.5px] font-medium border shrink-0", asPatient ? "bg-amber-soft text-amber border-transparent" : "border-line-strong text-muted")}>
            {asPatient ? "As patient" : "As clinic"}
          </button>
        )}
        <input value={text} onChange={(e) => setText(e.target.value)} className="input h-10" placeholder={asPatient ? "Type the patient's reply" : "Message"} />
        <button disabled={!text.trim() || pending || (!asPatient && !patientId)} aria-label="Send" className="h-10 w-10 shrink-0 rounded-lg bg-brand text-white grid place-items-center disabled:opacity-40"><SendHorizontal size={17} /></button>
      </form>
    </div>
  );
}

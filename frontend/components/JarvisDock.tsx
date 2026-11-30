"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowUp, Maximize2, Minimize2, X } from "lucide-react";
import Orb from "@/components/Orb";
import { Cards, Choices, Plan, Steps, statusLine } from "@/components/JarvisParts";
import { useJarvis } from "@/lib/jarvis";

/**
 * The assistant as a small orb in the bottom-right corner of every screen.
 * Tap it to type or speak; while it works, the live steps open above it.
 * Hidden on the full assistant page, which shows everything full size.
 */
export default function JarvisDock() {
  const j = useJarvis();
  const pathname = usePathname();
  const [open, setOpen] = useState(true);
  const [dismissed, setDismissed] = useState(false);

  const active = !!j && (j.phase !== "idle" || j.items.length > 0);
  useEffect(() => {
    if (j && j.phase !== "idle") { setDismissed(false); setOpen(true); }
  }, [j?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const [text, setText] = useState("");
  const [summoned, setSummoned] = useState(false);
  // Visits get the orb out of the way of the sticky sign bar.
  const raised = pathname.startsWith("/queue/");
  if (!j || !j.available || pathname === "/assistant") return null;
  if ((!active && !summoned) || dismissed) {
    return (
      <button
        onClick={() => { setDismissed(false); setOpen(true); setSummoned(true); }}
        aria-label="Ask the assistant"
        title="Ask the assistant (Ctrl+J)"
        className={`fixed z-50 right-4 ${raised ? "bottom-24" : "bottom-4"} rounded-full shadow-[0_8px_24px_-6px_rgb(0_0_0/0.45)] hover:scale-105 transition-transform jv-in`}
      >
        <Orb size={52} phase="idle" />
      </button>
    );
  }
  const last = j.items[j.items.length - 1];
  const choices = last && last.kind === "reply" ? last.choices : [];
  const live = j.cards.filter((c) => c.status === "pending" || c.status === "working");

  return (
    <div className="fixed z-50 right-3 bottom-3 left-3 sm:left-auto sm:w-[380px] jv-in" role="region" aria-label="Assistant">
      <div className="jv-surface rounded-2xl border border-white/12 shadow-[0_20px_60px_-15px_rgb(0_0_0/0.6)] overflow-hidden">
        <div className="flex items-center gap-2.5 px-3 py-2">
          <button onClick={() => (j.phase === "listening" || j.phase === "thinking" ? j.stop() : j.listen())} aria-label="Speak" className="rounded-full">
            <Orb size={52} phase={j.phase} levels={j.levels} />
          </button>
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-medium text-white">{j.name}</p>
            <p className="text-xs text-white/50 truncate" aria-live="polite">{statusLine(j.phase, j.name, j.wake)}</p>
          </div>
          <Link href="/assistant" aria-label="Open the assistant" className="h-8 w-8 rounded-full flex items-center justify-center text-white/50 hover:text-white"><Maximize2 size={14} /></Link>
          <button onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"} className="h-8 w-8 rounded-full flex items-center justify-center text-white/50 hover:text-white">
            <Minimize2 size={14} />
          </button>
          <button onClick={() => { setDismissed(true); setSummoned(false); }} aria-label="Hide" className="h-8 w-8 rounded-full flex items-center justify-center text-white/50 hover:text-white"><X size={15} /></button>
        </div>
        {open && (
          <div className="max-h-[48vh] overflow-y-auto px-3.5 pb-3.5 space-y-3">
            {j.plan && j.plan.length > 0 && <Plan plan={j.plan} />}
            <Steps items={j.items} limit={8} />
            <Cards cards={live} onConfirm={j.confirm} onCancel={j.cancel} onConfirmAll={j.confirmAll} />
            {j.phase === "idle" && <Choices choices={choices} onPick={j.ask} />}
          </div>
        )}
        <form
          onSubmit={(e) => { e.preventDefault(); if (text.trim()) { j.ask(text.trim()); setText(""); } }}
          className="flex items-center gap-2 px-3 pb-3"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Ask ${j.name}`}
            className="flex-1 h-9 rounded-full bg-white/[0.06] border border-white/10 px-3.5 text-sm text-white placeholder:text-white/35 outline-none focus:border-teal-300/40"
          />
          <button type="submit" aria-label="Send" className="h-9 w-9 rounded-full bg-teal-300/15 text-teal-100 flex items-center justify-center hover:bg-teal-300/25">
            <ArrowUp size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}

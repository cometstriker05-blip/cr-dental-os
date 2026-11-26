"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Maximize2, Minimize2, X } from "lucide-react";
import Orb from "@/components/Orb";
import { Cards, Choices, Plan, Steps, statusLine } from "@/components/JarvisParts";
import { useJarvis } from "@/lib/jarvis";

/**
 * The assistant while it works on other screens: a small ring and the live steps,
 * docked bottom-right over whatever page it has opened. Hidden on the assistant
 * home (which shows everything full size) and when there's nothing going on.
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

  if (!j || !j.available || pathname === "/" || !active || dismissed) return null;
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
          <Link href="/" aria-label="Open the assistant" className="h-8 w-8 rounded-full flex items-center justify-center text-white/50 hover:text-white"><Maximize2 size={14} /></Link>
          <button onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"} className="h-8 w-8 rounded-full flex items-center justify-center text-white/50 hover:text-white">
            <Minimize2 size={14} />
          </button>
          <button onClick={() => setDismissed(true)} aria-label="Hide" className="h-8 w-8 rounded-full flex items-center justify-center text-white/50 hover:text-white"><X size={15} /></button>
        </div>
        {open && (
          <div className="max-h-[48vh] overflow-y-auto px-3.5 pb-3.5 space-y-3">
            {j.plan && j.plan.length > 0 && <Plan plan={j.plan} />}
            <Steps items={j.items} limit={8} />
            <Cards cards={live} onConfirm={j.confirm} onCancel={j.cancel} onConfirmAll={j.confirmAll} />
            {j.phase === "idle" && <Choices choices={choices} onPick={j.ask} />}
          </div>
        )}
      </div>
    </div>
  );
}

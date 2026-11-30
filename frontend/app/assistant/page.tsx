"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUp, Ear, EarOff, LayoutDashboard, Mic, Navigation, NavigationOff, RotateCcw, Square, Volume2, VolumeX } from "lucide-react";
import Orb from "@/components/Orb";
import { Cards, Choices, Plan, Steps, statusLine } from "@/components/JarvisParts";
import { useJarvis } from "@/lib/jarvis";
import { getClinic } from "@/lib/clinic";

const SUGGESTIONS = [
  "What needs attention today?",
  "Who's booked for tomorrow?",
  "Who owes us the most?",
  "How did we do this month?",
];

function Toggle({ on, onClick, icon: Icon, offIcon: OffIcon, label }: {
  on: boolean; onClick: () => void; icon: any; offIcon: any; label: string;
}) {
  return (
    <button onClick={onClick} aria-pressed={on} title={label}
      className={`h-8 px-2.5 rounded-full flex items-center gap-1.5 text-xs border transition-colors ${
        on ? "border-teal-300/40 text-teal-200 bg-teal-300/[0.08]" : "border-white/10 text-white/45 hover:text-white/75"}`}>
      {on ? <Icon size={14} /> : <OffIcon size={14} />}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

export default function AssistantHome() {
  const j = useJarvis();
  const router = useRouter();
  const [input, setInput] = useState("");
  const [size, setSize] = useState(360);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fit = () => setSize(Math.round(Math.max(220, Math.min(window.innerWidth * 0.72, window.innerHeight * 0.44, 460))));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [j?.items.length, j?.cards.length, j?.plan]);

  // Clinics without AI land on the dashboard as before.
  useEffect(() => {
    if (j?.loaded && !j.available) router.replace("/today");
  }, [j?.loaded, j?.available, router]);

  if (!j || !j.loaded) return <div className="jv-surface min-h-[calc(100vh-3.5rem)] lg:min-h-screen" />;
  if (!j.available) {
    return (
      <div className="jv-surface min-h-[calc(100vh-3.5rem)] lg:min-h-screen flex flex-col items-center justify-center px-6 text-center">
        <Orb size={220} phase="idle" />
        <p className="mt-6 text-white text-lg font-medium">The assistant isn&apos;t switched on for this clinic</p>
        <p className="mt-1 text-white/50 text-sm max-w-sm">An admin can connect Google Cloud in Settings → AI. Everything else works as usual.</p>
        <Link href="/today" className="mt-5 text-sm text-teal-300 hover:underline">Open the dashboard</Link>
      </div>
    );
  }

  const busy = j.phase === "listening" || j.phase === "thinking";
  const last = j.items[j.items.length - 1];
  const choices = last && last.kind === "reply" ? last.choices : [];
  const pendingCards = j.cards.filter((c) => c.status !== "cancelled");
  const send = () => { j.ask(input); setInput(""); };
  const empty = j.items.length === 0;

  return (
    <div className="jv-surface min-h-[calc(100vh-3.5rem)] lg:min-h-screen flex flex-col">
      <header className="flex items-center gap-2 px-4 sm:px-6 pt-4">
        <p className="text-sm text-white/55 flex-1 truncate">{getClinic().clinic_name}</p>
        {j.wakeSupported && <Toggle on={j.wake} onClick={() => j.setWake(!j.wake)} icon={Ear} offIcon={EarOff} label={`Wake word “${j.name}”`} />}
        <Toggle on={!j.muted} onClick={() => j.setMuted(!j.muted)} icon={Volume2} offIcon={VolumeX} label="Voice" />
        <Toggle on={j.follow} onClick={() => j.setFollow(!j.follow)} icon={Navigation} offIcon={NavigationOff} label="Follow screens" />
        {!empty && (
          <button onClick={j.reset} title="New conversation" aria-label="New conversation" className="h-8 w-8 rounded-full flex items-center justify-center text-white/45 hover:text-white border border-white/10">
            <RotateCcw size={14} />
          </button>
        )}
        <Link href="/today" title="Dashboard" aria-label="Dashboard" className="h-8 w-8 rounded-full flex items-center justify-center text-white/45 hover:text-white border border-white/10">
          <LayoutDashboard size={14} />
        </Link>
      </header>

      <div className={`flex flex-col items-center transition-all duration-500 ${empty ? "pt-[6vh]" : "pt-2"}`}>
        <button onClick={() => (busy ? j.stop() : j.listen())} aria-label={busy ? "Stop" : "Speak to the assistant"}
          className="relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300/60 transition-transform active:scale-[0.98]">
          <Orb size={empty ? size : Math.round(size * 0.62)} phase={j.phase} levels={j.levels} />
          {j.phase === "listening" && (
            <span className="absolute inset-0 flex items-center justify-center">
              <Square size={18} className="text-white/70" fill="currentColor" />
            </span>
          )}
        </button>
        <h1 className="mt-1 text-[28px] sm:text-[34px] font-light tracking-[0.02em] text-white">{j.name}</h1>
        <p className="mt-1 text-sm text-white/50 min-h-5" aria-live="polite">{statusLine(j.phase, j.name, j.wake)}</p>
      </div>

      <div ref={logRef} className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 pt-6 pb-4 overflow-y-auto space-y-4">
        {empty ? (
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => j.ask(s)}
                className="text-[13.5px] text-white/75 px-3.5 h-9 rounded-full border border-white/12 bg-white/[0.03] hover:border-teal-300/50 hover:text-white">
                {s}
              </button>
            ))}
          </div>
        ) : (
          <>
            {j.plan && j.plan.length > 0 && <Plan plan={j.plan} />}
            <Steps items={j.items} />
            <Cards cards={pendingCards} onConfirm={j.confirm} onCancel={j.cancel} onConfirmAll={j.confirmAll} />
            {!busy && <Choices choices={choices} onPick={j.ask} />}
          </>
        )}
      </div>

      <div className="w-full max-w-2xl mx-auto px-4 sm:px-6 pb-5">
        <div className="flex items-center gap-2 rounded-2xl border border-white/12 bg-white/[0.04] backdrop-blur px-2 py-1.5 focus-within:border-teal-300/50">
          <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }}
            placeholder={`Ask ${j.name} to do anything…`} aria-label="Message the assistant"
            className="flex-1 bg-transparent px-2 h-10 text-[15px] text-white placeholder:text-white/35 !border-0 !shadow-none focus:outline-none" />
          <button onClick={() => (busy ? j.stop() : j.listen())} aria-label="Speak"
            className={`h-10 w-10 rounded-xl flex items-center justify-center ${j.phase === "listening" ? "bg-teal-300 text-[#04110f]" : "text-white/60 hover:text-white"}`}>
            <Mic size={18} />
          </button>
          <button onClick={send} disabled={!input.trim() || busy} aria-label="Send"
            className="h-10 w-10 rounded-xl bg-teal-300 text-[#04110f] flex items-center justify-center disabled:opacity-30">
            <ArrowUp size={18} />
          </button>
        </div>
        <p className="mt-2 text-center text-[11px] text-white/30">Changes wait for your confirmation. Ctrl+J to talk from any screen.</p>
      </div>
    </div>
  );
}

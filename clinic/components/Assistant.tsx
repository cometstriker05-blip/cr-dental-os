"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, X } from "lucide-react";
import { ask, type Answer } from "@/app/(staff)/assistant";

/** The assistant lives in the corner as a small orb and opens only when tapped. */
export function Assistant() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [log, setLog] = useState<{ q: string; a?: Answer }[]>([]);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Pages with a bottom action bar push the orb up so it never covers a button.
  const raised = usePathname().startsWith("/visit");

  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 50); }, [open]);
  useEffect(() => { body.current?.scrollTo({ top: 1e6, behavior: "smooth" }); }, [log]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); if ((e.ctrlKey || e.metaKey) && e.key === "j") { e.preventDefault(); setOpen((o) => !o); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);

  const go = (text: string) => {
    const t = text.trim();
    if (!t) return;
    setQ("");
    setLog((l) => [...l, { q: t }]);
    start(async () => {
      const a = await ask(t).catch(() => ({ text: "Sorry, I couldn't answer that just now." }));
      setLog((l) => l.map((x, i) => (i === l.length - 1 ? { ...x, a } : x)));
    });
  };

  return (
    <>
      <button onClick={() => setOpen((o) => !o)} aria-label={open ? "Close the assistant" : "Open the assistant"} title="Assistant (Ctrl+J)"
        className={`fixed z-30 right-4 lg:right-6 ${raised ? "bottom-[calc(140px+env(safe-area-inset-bottom))] lg:bottom-[84px]" : "bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-6"} h-14 w-14 rounded-full bg-[#04090b] shadow-pop grid place-items-center transition-transform hover:scale-[1.04] active:scale-95`}>
        <Orb size={56} busy={pending} />
      </button>

      {open && (
        <div role="dialog" aria-label="Assistant"
          className={`pop fixed z-30 right-3 lg:right-6 ${raised ? "bottom-[calc(208px+env(safe-area-inset-bottom))] lg:bottom-[152px]" : "bottom-[calc(144px+env(safe-area-inset-bottom))] lg:bottom-[92px]"} w-[calc(100vw-24px)] max-w-[380px] max-h-[min(560px,calc(100dvh-180px))] flex flex-col rounded-2xl bg-surface shadow-pop overflow-hidden`}>
          <div className="flex items-center justify-between px-4 h-12 border-b border-line">
            <p className="text-[14px] font-semibold">Assistant</p>
            <button onClick={() => setOpen(false)} aria-label="Close" className="h-8 w-8 -mr-1.5 grid place-items-center rounded-lg text-muted hover:bg-sunken"><X size={17} /></button>
          </div>
          <div ref={body} className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-3 text-[13.5px]">
            {log.length === 0 && (
              <>
                <p className="text-muted">Ask about today, a patient, or money.</p>
                <div className="flex flex-col gap-1.5">
                  {["Who's waiting for the doctor?", "How much did we collect today?", "Who owes us money?", "Find Ramesh"].map((s) => (
                    <button key={s} onClick={() => go(s)} className="text-left px-3 py-2 rounded-lg border border-line hover:bg-sunken text-ink-2">{s}</button>
                  ))}
                </div>
              </>
            )}
            {log.map((m, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <p className="self-end max-w-[85%] rounded-2xl rounded-br-md bg-ink text-white px-3 py-2">{m.q}</p>
                {m.a ? (
                  <div className="self-start max-w-[92%] rounded-2xl rounded-bl-md bg-sunken px-3 py-2 whitespace-pre-line">
                    {m.a.text}
                    {m.a.links && m.a.links.length > 0 && (
                      <div className="flex flex-col gap-1 mt-2">{m.a.links.map((l) => <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="text-brand font-medium hover:underline">{l.label}</Link>)}</div>
                    )}
                  </div>
                ) : <p className="self-start text-muted px-1">Thinking…</p>}
              </div>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); go(q); }} className="p-2.5 border-t border-line flex gap-2">
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask anything" className="input h-10" aria-label="Ask the assistant" />
            <button disabled={!q.trim() || pending} aria-label="Ask" className="h-10 w-10 shrink-0 rounded-lg bg-ink text-white grid place-items-center disabled:opacity-40"><ArrowUp size={17} /></button>
          </form>
        </div>
      )}
    </>
  );
}

function Orb({ size, busy }: { size: number; busy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  useEffect(() => {
    const c = ref.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = size * dpr;
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    const N = 54, pts: number[][] = [];
    for (let i = 0; i < N; i++) { const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963; pts.push([Math.cos(th) * r, y, Math.sin(th) * r]); }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let t = 0, raf = 0;
    const m = size / 2, R = size * 0.3;
    const frame = () => {
      t += still ? 0 : busyRef.current ? 0.04 : 0.012;
      g.clearRect(0, 0, size, size);
      const rot = t * 0.6;
      const P = pts.map(([x, y, z]) => { const x1 = x * Math.cos(rot) - z * Math.sin(rot), z1 = x * Math.sin(rot) + z * Math.cos(rot); return [m + x1 * R * 0.86, m + (y * 0.9 - z1 * 0.4) * R * 0.86, z1]; });
      g.lineWidth = 0.5;
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
        const dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1], dz = pts[i][2] - pts[j][2];
        if (dx * dx + dy * dy + dz * dz < 0.32) { g.strokeStyle = `rgba(94,234,212,${0.1 + 0.2 * (P[i][2] + 1) / 2})`; g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(P[j][0], P[j][1]); g.stroke(); }
      }
      const e = (busyRef.current ? 0.12 : 0.05) + 0.03 * Math.sin(t * 2.4);
      g.save(); g.globalCompositeOperation = "lighter";
      for (const [w, a, b] of [[7, 0.1, 0], [3, 0.45, 8], [1.3, 1, 0]]) {
        g.beginPath();
        for (let k = 0; k <= 80; k++) {
          const ang = (k / 80) * Math.PI * 2, rr = R * (1.08 + e * 0.5 * Math.sin(ang * 6 + t * 3));
          const x = m + Math.cos(ang) * rr, y = m + Math.sin(ang) * rr;
          k ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.closePath(); g.lineWidth = w; g.strokeStyle = `rgba(94,234,212,${a})`; g.shadowColor = "rgba(45,212,191,.9)"; g.shadowBlur = b; g.stroke();
      }
      g.restore();
      raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, [size]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden />;
}

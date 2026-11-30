"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Eraser, Undo2 } from "lucide-react";
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export const BANDS = [
  { key: "complaint", label: "Complaint", hint: "c/o pain lower left 3 days", h: 1 },
  { key: "findings", label: "Findings", hint: "36 deep caries, TTP+", h: 1.2 },
  { key: "treatment", label: "Treatment done", hint: "36 access opening, BMP", h: 1.2 },
  { key: "rx", label: "Prescription", hint: "Amox 500 1-0-1 x 5d", h: 1.4 },
  { key: "next", label: "Next visit", hint: "Obturation 1 week", h: 0.8 },
] as const;

type Pt = [number, number, number]; // x, y, pressure (in CSS px of a 1000-wide page)
type Stroke = Pt[];
export type InkHandle = { toPng: () => string | null; isEmpty: () => boolean; clear: () => void };

const PAGE_W = 1000;
const BAND_H = 118;

/** A lined page split into labelled bands. Pen input only once a stylus is seen (palm rejection). */
export const InkPad = forwardRef<InkHandle, { onChange?: (empty: boolean) => void; initial?: string | null }>(function InkPad({ onChange, initial }, ref) {
  // A saved draft comes back as a picture of the page; new strokes go on top of it.
  const base = useRef<HTMLImageElement | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const penSeen = useRef(false);
  const scale = useRef(1);
  const [count, setCount] = useState(0);
  const pageH = BANDS.reduce((n, b) => n + b.h * BAND_H, 0);

  const paint = useCallback((g: CanvasRenderingContext2D, k: number, forExport = false) => {
    g.save();
    g.scale(k, k);
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, PAGE_W, pageH);
    let y = 0;
    for (const [i, b] of BANDS.entries()) {
      const h = b.h * BAND_H;
      if (i > 0) { g.strokeStyle = "#d9d7d1"; g.setLineDash([6, 6]); g.lineWidth = 1; g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(PAGE_W, y + 0.5); g.stroke(); g.setLineDash([]); }
      g.fillStyle = forExport ? "#555" : "#a3a29b";
      g.font = "600 13px Inter Variable, system-ui, sans-serif";
      g.fillText(b.label.toUpperCase(), 16, y + 22);
      if (!forExport && !strokes.current.length && !base.current) { g.fillStyle = "#cfcdc6"; g.font = "italic 15px system-ui, sans-serif"; g.fillText(`e.g. ${b.hint}`, 16, y + 50); }
      y += h;
    }
    if (base.current) g.drawImage(base.current, 0, 0, PAGE_W, pageH);
    g.strokeStyle = "#16263d";
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const s of [...strokes.current, ...(current.current ? [current.current] : [])]) {
      for (let i = 1; i < s.length; i++) {
        const [x0, y0] = s[i - 1], [x1, y1, p] = s[i];
        g.lineWidth = 1.4 + p * 2.2;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
      if (s.length === 1) { g.beginPath(); g.arc(s[0][0], s[0][1], 1.6, 0, Math.PI * 2); g.fillStyle = "#16263d"; g.fill(); }
    }
    g.restore();
  }, [pageH]);

  const redraw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    paint(c.getContext("2d")!, scale.current * dpr);
  }, [paint]);

  useEffect(() => {
    const fit = () => {
      const c = canvas.current, w = wrap.current;
      if (!c || !w) return;
      const dpr = window.devicePixelRatio || 1;
      scale.current = w.clientWidth / PAGE_W;
      c.style.width = `${w.clientWidth}px`;
      c.style.height = `${pageH * scale.current}px`;
      c.width = Math.round(w.clientWidth * dpr);
      c.height = Math.round(pageH * scale.current * dpr);
      redraw();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap.current!);
    return () => ro.disconnect();
  }, [pageH, redraw]);

  const pos = (e: React.PointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    const p = e.pointerType === "pen" ? (e.pressure || 0.5) : 0.45;
    return [(e.clientX - r.left) / scale.current, (e.clientY - r.top) / scale.current, p];
  };
  const accept = (e: React.PointerEvent) => {
    if (e.pointerType === "pen") penSeen.current = true;
    return !(penSeen.current && e.pointerType === "touch");
  };

  const changed = () => { setCount(strokes.current.length + (base.current ? 1 : 0)); onChange?.(strokes.current.length === 0 && !base.current); };

  useEffect(() => {
    if (!initial) return;
    const img = new Image();
    img.onload = () => { base.current = img; changed(); redraw(); };
    img.src = initial;
  }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    isEmpty: () => strokes.current.length === 0 && !base.current,
    clear: () => { strokes.current = []; base.current = null; changed(); redraw(); },
    toPng: () => {
      if (!strokes.current.length && !base.current) return null;
      const c = document.createElement("canvas");
      const k = 1.4;
      c.width = PAGE_W * k; c.height = pageH * k;
      paint(c.getContext("2d")!, k, true);
      return c.toDataURL("image/png");
    },
  }));

  return (
    <div>
      <div ref={wrap} className="relative rounded-xl overflow-hidden ring-1 ring-lineStrong bg-white">
        <canvas
          ref={canvas}
          className="block touch-none cursor-crosshair"
          onPointerDown={(e) => {
            if (!accept(e)) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            current.current = [pos(e)];
            redraw();
          }}
          onPointerMove={(e) => {
            if (!current.current || !accept(e)) return;
            const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
            for (const ev of evs) {
              const r = canvas.current!.getBoundingClientRect();
              current.current.push([(ev.clientX - r.left) / scale.current, (ev.clientY - r.top) / scale.current, e.pointerType === "pen" ? (ev.pressure || 0.5) : 0.45]);
            }
            redraw();
          }}
          onPointerUp={() => {
            if (!current.current) return;
            strokes.current.push(current.current);
            current.current = null;
            changed();
            redraw();
          }}
          onPointerCancel={() => { current.current = null; redraw(); }}
        />
      </div>
      <div className="flex items-center gap-1.5 mt-2">
        <button type="button" disabled={!strokes.current.length} onClick={() => { strokes.current.pop(); changed(); redraw(); }}
          className={cx("h-8 px-2.5 rounded-lg text-[13px] inline-flex items-center gap-1.5 text-ink/75 hover:bg-ink/[0.05] disabled:opacity-40")}><Undo2 size={15} />Undo</button>
        <button type="button" disabled={!count} onClick={() => { strokes.current = []; base.current = null; changed(); redraw(); }}
          className="h-8 px-2.5 rounded-lg text-[13px] inline-flex items-center gap-1.5 text-ink/75 hover:bg-ink/[0.05] disabled:opacity-40"><Eraser size={15} />Clear page</button>
        <span className="ml-auto text-xs text-muted">Write with the stylus. Your palm can rest on the screen.</span>
      </div>
    </div>
  );
});

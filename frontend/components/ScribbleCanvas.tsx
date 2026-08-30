"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";

type Pt = { x: number; y: number; p: number };
type Stroke = { points: Pt[] };

export type ScribbleCanvasHandle = {
  /** Flattens the drawing onto a white background and returns a PNG blob. */
  toPngBlob: () => Promise<Blob | null>;
  /** Same flattened image as an offscreen canvas, so callers can crop bands out of it. */
  toFlatCanvas: () => HTMLCanvasElement | null;
  clear: () => void;
  undo: () => void;
  isEmpty: () => boolean;
};

const BASE_WIDTH = 2.2; // px at pressure 0.5 — roughly a fine-liner

// Claude's vision model downsizes anything past ~1568px on the long edge, so
// aim just under that: big enough to resolve individual digits, without wasting
// upload on pixels that get thrown away. Scale adapts to the canvas size rather
// than being a fixed multiplier (a phone-sized canvas needs more magnification
// than a large tablet one).
const TARGET_LONG_EDGE = 1400;
const MIN_SCALE = 1.5;
const MAX_SCALE = 3.5;

/**
 * A diary-style ruled writing surface for stylus input.
 *
 * Strokes are kept as points in CSS-pixel space (not baked into the bitmap) so we
 * can redraw on resize, undo cleanly, and export at a higher resolution than the
 * on-screen canvas. The ruled lines are CSS-only and deliberately NOT exported —
 * a clean white background reads better than one with lines through the writing.
 */
const ScribbleCanvas = forwardRef<ScribbleCanvasHandle, { className?: string; onStrokeEnd?: () => void }>(
  function ScribbleCanvas({ className, onStrokeEnd }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const strokesRef = useRef<Stroke[]>([]);
    const drawingRef = useRef(false);
    // Once a real pen touches the screen we ignore finger/palm input entirely.
    const penSeenRef = useRef(false);
    const [, forceRender] = useState(0);

    const widthFor = (p: number) => BASE_WIDTH * (0.55 + (p > 0 ? p : 0.5));

    const drawStroke = useCallback((ctx: CanvasRenderingContext2D, s: Stroke, scale = 1) => {
      const pts = s.points;
      if (pts.length === 0) return;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#12181B";

      if (pts.length === 1) {
        const p = pts[0];
        ctx.beginPath();
        ctx.arc(p.x * scale, p.y * scale, (widthFor(p.p) * scale) / 2, 0, Math.PI * 2);
        ctx.fillStyle = "#12181B";
        ctx.fill();
        return;
      }
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        ctx.beginPath();
        ctx.lineWidth = widthFor(b.p) * scale;
        ctx.moveTo(a.x * scale, a.y * scale);
        ctx.lineTo(b.x * scale, b.y * scale);
        ctx.stroke();
      }
    }, []);

    const redraw = useCallback(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
      for (const s of strokesRef.current) drawStroke(ctx, s);
    }, [drawStroke]);

    // Keep the bitmap matched to the element's CSS size (and to DPR for sharpness).
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(rect.width * dpr));
        canvas.height = Math.max(1, Math.round(rect.height * dpr));
        redraw();
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(canvas);
      return () => ro.disconnect();
    }, [redraw]);

    function pointFrom(e: React.PointerEvent<HTMLCanvasElement>): Pt {
      const rect = e.currentTarget.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top, p: e.pressure };
    }

    function shouldIgnore(e: React.PointerEvent<HTMLCanvasElement>) {
      if (e.pointerType === "pen") {
        penSeenRef.current = true;
        return false;
      }
      // Palm rejection: after a pen has been used, ignore touch on this surface.
      return e.pointerType === "touch" && penSeenRef.current;
    }

    function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
      if (shouldIgnore(e)) return;
      e.preventDefault();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      drawingRef.current = true;
      strokesRef.current.push({ points: [pointFrom(e)] });
      redraw();
      forceRender((n) => n + 1);
    }

    function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
      if (!drawingRef.current || shouldIgnore(e)) return;
      e.preventDefault();
      const stroke = strokesRef.current[strokesRef.current.length - 1];
      if (!stroke) return;
      // getCoalescedEvents gives every sample the digitizer captured between frames,
      // which is what makes stylus lines smooth instead of polygonal. It can also
      // hand back an empty list (untrusted/synthetic events, some browsers), so
      // always fall back to the event itself rather than dropping the sample.
      let samples: Array<PointerEvent> = [];
      if (typeof e.nativeEvent.getCoalescedEvents === "function") {
        try { samples = e.nativeEvent.getCoalescedEvents(); } catch { samples = []; }
      }
      if (samples.length === 0) samples = [e.nativeEvent];

      const rect = e.currentTarget.getBoundingClientRect();
      for (const ev of samples) {
        stroke.points.push({ x: ev.clientX - rect.left, y: ev.clientY - rect.top, p: ev.pressure });
      }
      redraw();
    }

    function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
      if (!drawingRef.current) return;
      drawingRef.current = false;
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      forceRender((n) => n + 1);
      // Signal that a stroke finished, so the page can debounce auto-recognition
      // once the pen has been idle for a moment.
      onStrokeEnd?.();
    }

    // Renders the strokes onto a white background at a resolution tuned for
    // recognition (see TARGET_LONG_EDGE). Shared by the PNG export and the
    // in-browser OCR path, which crops bands out of this canvas.
    const flatten = useCallback((): HTMLCanvasElement | null => {
      const canvas = canvasRef.current;
      if (!canvas || strokesRef.current.length === 0) return null;
      const rect = canvas.getBoundingClientRect();
      const scale = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, TARGET_LONG_EDGE / Math.max(rect.width, rect.height))
      );
      const out = document.createElement("canvas");
      out.width = Math.round(rect.width * scale);
      out.height = Math.round(rect.height * scale);
      const ctx = out.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, out.width, out.height);
      for (const s of strokesRef.current) drawStroke(ctx, s, scale);
      return out;
    }, [drawStroke]);

    useImperativeHandle(ref, () => ({
      isEmpty: () => strokesRef.current.length === 0,
      clear: () => {
        strokesRef.current = [];
        redraw();
        forceRender((n) => n + 1);
      },
      undo: () => {
        strokesRef.current.pop();
        redraw();
        forceRender((n) => n + 1);
      },
      toFlatCanvas: () => flatten(),
      toPngBlob: async () => {
        const out = flatten();
        if (!out) return null;
        return new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
      },
    }));

    return (
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerUp}
        // touch-action:none stops the tablet scrolling/zooming while writing.
        className={`w-full touch-none cursor-crosshair rounded-lg bg-white ${className || ""}`}
        style={{
          backgroundImage:
            "repeating-linear-gradient(to bottom, transparent 0px, transparent 43px, #D9E2EC 43px, #D9E2EC 44px)",
        }}
      />
    );
  }
);

export default ScribbleCanvas;

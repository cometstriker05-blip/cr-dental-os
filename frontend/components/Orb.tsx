"use client";

import { useEffect, useRef } from "react";

export type OrbPhase = "idle" | "listening" | "thinking" | "speaking" | "error";

/**
 * The assistant's presence: a glowing ring whose edge ripples with the voice,
 * holding a slowly turning sphere of points and threads (after the NCS-style
 * audio visualiser). `levels()` returns 0..1 energy per band from the mic, or a
 * synthetic envelope while the assistant speaks.
 */
export default function Orb({ size, phase, levels, className = "" }: {
  size: number;
  phase: OrbPhase;
  levels?: () => Float32Array | null;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);
  const levelsRef = useRef(levels);
  phaseRef.current = phase;
  levelsRef.current = levels;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = size < 160;
    // Points on a sphere (Fibonacci lattice), turned in 3D and projected.
    const N = small ? 70 : 240;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = i * 2.399963;
      pts.push([Math.cos(th) * r, y, Math.sin(th) * r]);
    }
    // Neighbour pairs, fixed once, for the threads.
    const pairs: [number, number][] = [];
    const LIMIT = small ? 0.5 : 0.32;
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1], dz = pts[i][2] - pts[j][2];
      if (dx * dx + dy * dy + dz * dz < LIMIT * LIMIT) pairs.push([i, j]);
    }

    const SEG = small ? 96 : 180;
    const smooth = new Float32Array(SEG);
    let energy = 0, rot = 0, raf = 0, last = performance.now(), t = 0;
    let hue = 168;

    function bandAt(bands: Float32Array | null, a: number) {
      if (!bands || !bands.length) return 0;
      // Mirror the spectrum around the ring so it's symmetric, like the reference.
      const u = Math.abs(((a / (Math.PI * 2)) % 1) * 2 - 1);
      const idx = Math.min(bands.length - 1, Math.floor(u * (bands.length - 1)));
      return bands[idx];
    }

    function frame(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      const ph = phaseRef.current;
      const bands = levelsRef.current?.() || null;
      let level = 0;
      if (bands) for (let i = 0; i < bands.length; i++) level += bands[i];
      level = bands && bands.length ? level / bands.length : 0;
      // Breathing when there's no sound.
      const breath = ph === "thinking" ? 0.18 + 0.12 * Math.sin(t * 5) : ph === "idle" ? 0.05 + 0.03 * Math.sin(t * 1.4) : 0.06;
      energy += (Math.max(level * 1.6, breath) - energy) * Math.min(1, dt * 9);
      rot += dt * (ph === "thinking" ? 1.6 : ph === "listening" ? 0.5 : 0.22) * (reduceMotion ? 0.2 : 1);
      const targetHue = ph === "thinking" ? 196 : ph === "error" ? 8 : ph === "listening" ? 150 : ph === "speaking" ? 172 : 168;
      hue += (targetHue - hue) * Math.min(1, dt * 3);

      const c = size / 2;
      const R = size * 0.34;
      ctx.clearRect(0, 0, size, size);

      // Soft halo.
      const halo = ctx.createRadialGradient(c, c, R * 0.6, c, c, R * 1.55);
      halo.addColorStop(0, `hsla(${hue}, 90%, 55%, ${0.08 + energy * 0.25})`);
      halo.addColorStop(1, "hsla(0,0%,0%,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, size, size);

      // Inner sphere of threads.
      const cr = Math.cos(rot), sr = Math.sin(rot), tilt = 0.45 + 0.1 * Math.sin(t * 0.3);
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const inner = R * (0.86 + energy * 0.12);
      const proj = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const [x, y, z] = pts[i];
        const x1 = x * cr - z * sr, z1 = x * sr + z * cr;
        const y2 = y * ct - z1 * st, z2 = y * st + z1 * ct;
        const wobble = 1 + energy * 0.25 * Math.sin(i * 1.7 + t * 4);
        proj[i * 3] = c + x1 * inner * wobble;
        proj[i * 3 + 1] = c + y2 * inner * wobble;
        proj[i * 3 + 2] = z2;
      }
      ctx.lineWidth = small ? 0.5 : 0.6;
      for (const [a, b] of pairs) {
        const depth = (proj[a * 3 + 2] + proj[b * 3 + 2]) / 2;
        const alpha = (0.05 + 0.22 * (depth + 1) / 2) * (0.55 + energy);
        ctx.strokeStyle = `hsla(${hue}, 85%, 62%, ${Math.min(0.55, alpha)})`;
        ctx.beginPath();
        ctx.moveTo(proj[a * 3], proj[a * 3 + 1]);
        ctx.lineTo(proj[b * 3], proj[b * 3 + 1]);
        ctx.stroke();
      }
      for (let i = 0; i < N; i++) {
        const z = proj[i * 3 + 2];
        ctx.fillStyle = `hsla(${hue}, 90%, 75%, ${0.25 + 0.6 * (z + 1) / 2})`;
        ctx.fillRect(proj[i * 3] - 0.8, proj[i * 3 + 1] - 0.8, small ? 1.2 : 1.6, small ? 1.2 : 1.6);
      }

      // The ring: edge pushed out by each frequency band, smoothed.
      for (let i = 0; i < SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        const v = bandAt(bands, a) * 0.9 + energy * 0.25 * (0.5 + 0.5 * Math.sin(a * 6 + t * 3));
        smooth[i] += (v - smooth[i]) * Math.min(1, dt * 14);
      }
      const ring = () => {
        ctx.beginPath();
        for (let i = 0; i <= SEG; i++) {
          const k = i % SEG;
          const a = (k / SEG) * Math.PI * 2 + rot * 0.15;
          const r = R * (1.02 + smooth[k] * 0.32);
          const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const passes: [number, number, number][] = small
        ? [[10, 0.12, 0], [4, 0.45, 8], [1.6, 1, 0]]
        : [[26, 0.08, 0], [12, 0.18, 0], [5, 0.55, 18], [2, 1, 0]];
      for (const [w, a, blur] of passes) {
        ring();
        ctx.lineWidth = w * (0.8 + energy * 0.6);
        ctx.strokeStyle = `hsla(${hue}, 95%, ${w < 3 ? 85 : 58}%, ${a})`;
        ctx.shadowColor = `hsla(${hue}, 95%, 55%, 0.9)`;
        ctx.shadowBlur = blur;
        ctx.stroke();
      }
      ctx.restore();

      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else { last = performance.now(); raf = requestAnimationFrame(frame); }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", onVis); };
  }, [size]);

  return <canvas ref={canvasRef} className={className} style={{ width: size, height: size }} aria-hidden />;
}

"use client";

import { Check } from "lucide-react";
import { APPT, JOURNEY, apptTone } from "@/lib/status";

/** Coloured pill with the state's icon. */
export function StatusChip({ status, size = "md" }: { status: string; size?: "sm" | "md" }) {
  const t = apptTone(status);
  const Icon = t.icon;
  const sm = size === "sm";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap no-underline ${t.soft} ${sm ? "h-5 px-1.5 text-[11px]" : "h-6 px-2 text-xs"}`}>
      <Icon size={sm ? 11 : 13} strokeWidth={2.2} aria-hidden />
      {t.label}
    </span>
  );
}

export function StatusDot({ status, pulse }: { status: string; pulse?: boolean }) {
  const t = apptTone(status);
  return (
    <span className={`inline-block w-2 h-2 rounded-full shrink-0 ${t.dot} ${pulse ? `pulse-dot ${t.text}` : ""}`} aria-hidden />
  );
}

/**
 * Counts per state that double as a filter: tap a colour to show only those
 * patients, tap again to show everyone.
 */
export function StatusLegend({ counts, active, onToggle, order = ["scheduled", "confirmed", "checked_in", "in_progress", "completed", "no_show"] }: {
  counts: Record<string, number>;
  active?: string | null;
  onToggle?: (status: string | null) => void;
  order?: string[];
}) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter by status">
      {order.map((s) => {
        const t = APPT[s];
        const n = counts[s] || 0;
        const on = active === s;
        const Icon = t.icon;
        return (
          <button
            key={s}
            type="button"
            onClick={() => onToggle?.(on ? null : s)}
            aria-pressed={on}
            className={`group shrink-0 inline-flex items-center gap-1.5 h-8 pl-2 pr-2.5 rounded-full border text-[13px] transition-all ${
              on ? `${t.solid} border-transparent shadow-sm` : n ? "bg-surface border-line text-ink hover:border-lineStrong" : "bg-surface border-line text-faint"
            } ${active && !on ? "opacity-55" : ""}`}
          >
            <span className={`w-5 h-5 rounded-full flex items-center justify-center ${on ? "bg-white/20" : n ? `${t.dot} text-white` : "bg-ink/[0.06]"}`}>
              <Icon size={11} strokeWidth={2.4} aria-hidden />
            </span>
            <span className="tabular-nums font-semibold">{n}</span>
            <span className={on ? "" : "text-muted"}>{t.short}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Booked → Confirmed → Waiting → In chair → Done, with the current step lit.
 * Tapping the next step moves the visit along.
 */
export function Journey({ status, onStep }: { status: string; onStep?: (status: string) => void }) {
  const off = status === "cancelled" || status === "no_show";
  const at = JOURNEY.indexOf(status as (typeof JOURNEY)[number]);
  return (
    <ol className={`flex items-start ${off ? "opacity-40 grayscale" : ""}`} aria-label="Visit progress">
      {JOURNEY.map((s, i) => {
        const t = APPT[s];
        const Icon = t.icon;
        const done = at > i;
        const now = at === i;
        const next = at + 1 === i && !off;
        return (
          <li key={s} className="flex-1 flex flex-col items-center relative">
            {i > 0 && <span className={`absolute top-[15px] right-1/2 w-full h-[3px] -z-0 rounded ${at >= i ? APPT[JOURNEY[i]].dot : "bg-ink/[0.08]"}`} aria-hidden />}
            <button
              type="button"
              disabled={!next || !onStep}
              onClick={() => onStep?.(s)}
              title={next ? `Move to ${t.label.toLowerCase()}` : t.label}
              className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                now ? `${t.solid} ring-4 ${t.ring} ring-opacity-40 shadow-sm` :
                done ? `${t.dot} text-white` :
                next && onStep ? `bg-surface border-2 border-dashed ${t.text} border-current hover:scale-110 cursor-pointer` :
                "bg-surface border border-line text-faint"
              }`}
            >
              {done ? <Check size={15} strokeWidth={2.6} /> : <Icon size={15} strokeWidth={2.2} />}
            </button>
            <span className={`mt-1.5 text-[11px] leading-tight text-center ${now ? `${t.text} font-semibold` : done ? "text-ink/70" : "text-faint"}`}>{t.short}</span>
          </li>
        );
      })}
    </ol>
  );
}

import {
  Ban, CalendarCheck2, CalendarClock, CheckCircle2, Hourglass, Stethoscope, UserX, type LucideIcon,
} from "lucide-react";

/**
 * One visual language for where a patient is in their visit. Every screen reads
 * colour, icon and label from here, so "amber" always means waiting, everywhere.
 *
 *   dot   small solid marker (legend, list rows)
 *   soft  tinted card: background, border and text
 *   bar   the coloured leading edge of a calendar block
 *   solid filled chip / button background
 */
export type Tone = {
  label: string;
  short: string;
  icon: LucideIcon;
  dot: string;
  soft: string;
  bar: string;
  solid: string;
  text: string;
  ring: string;
};

export const APPT: Record<string, Tone> = {
  scheduled: {
    label: "Booked", short: "Booked", icon: CalendarClock,
    dot: "bg-slate-400",
    soft: "bg-slate-50 border-slate-200 text-slate-900 dark:bg-slate-400/10 dark:border-slate-400/25 dark:text-slate-100",
    bar: "border-l-slate-400", solid: "bg-slate-500 text-white", text: "text-slate-600 dark:text-slate-300", ring: "ring-slate-300",
  },
  confirmed: {
    label: "Confirmed", short: "Confirmed", icon: CalendarCheck2,
    dot: "bg-sky-500",
    soft: "bg-sky-50 border-sky-200 text-sky-950 dark:bg-sky-400/10 dark:border-sky-400/30 dark:text-sky-50",
    bar: "border-l-sky-500", solid: "bg-sky-600 text-white", text: "text-sky-700 dark:text-sky-300", ring: "ring-sky-300",
  },
  checked_in: {
    label: "Waiting", short: "Waiting", icon: Hourglass,
    dot: "bg-amber-500",
    soft: "bg-amber-50 border-amber-300 text-amber-950 dark:bg-amber-400/10 dark:border-amber-400/35 dark:text-amber-50",
    bar: "border-l-amber-500", solid: "bg-amber-500 text-white", text: "text-amber-700 dark:text-amber-300", ring: "ring-amber-300",
  },
  in_progress: {
    label: "In chair", short: "In chair", icon: Stethoscope,
    dot: "bg-violet-500",
    soft: "bg-violet-600 border-violet-600 text-white dark:bg-violet-500 dark:border-violet-500",
    bar: "border-l-violet-800", solid: "bg-violet-600 text-white", text: "text-violet-700 dark:text-violet-300", ring: "ring-violet-300",
  },
  completed: {
    label: "Done", short: "Done", icon: CheckCircle2,
    dot: "bg-emerald-500",
    soft: "bg-emerald-50/70 border-emerald-200 text-emerald-950/70 dark:bg-emerald-400/10 dark:border-emerald-400/25 dark:text-emerald-50/70",
    bar: "border-l-emerald-500", solid: "bg-emerald-600 text-white", text: "text-emerald-700 dark:text-emerald-300", ring: "ring-emerald-300",
  },
  no_show: {
    label: "No-show", short: "No-show", icon: UserX,
    dot: "bg-rose-500",
    soft: "bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-400/10 dark:border-rose-400/30 dark:text-rose-100",
    bar: "border-l-rose-500", solid: "bg-rose-600 text-white", text: "text-rose-700 dark:text-rose-300", ring: "ring-rose-300",
  },
  cancelled: {
    label: "Cancelled", short: "Cancelled", icon: Ban,
    dot: "bg-zinc-300 dark:bg-zinc-600",
    soft: "bg-stripes border-zinc-200 text-zinc-400 line-through dark:border-zinc-700 dark:text-zinc-500",
    bar: "border-l-zinc-300", solid: "bg-zinc-400 text-white", text: "text-zinc-500", ring: "ring-zinc-300",
  },
};

export const apptTone = (status?: string) => APPT[status || "scheduled"] || APPT.scheduled;

/** The path a visit takes, in order; drawn as the journey bar. */
export const JOURNEY = ["scheduled", "confirmed", "checked_in", "in_progress", "completed"] as const;

/** Minutes since a timestamp, as "4m" / "1h 05m". */
export function sinceLabel(iso?: string | null, now = Date.now()) {
  if (!iso) return "";
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
}

/** Soft colour per person, so the same patient is the same colour on every screen. */
const HUES = [
  "bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200", "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200", "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-200", "bg-rose-100 text-rose-800 dark:bg-rose-400/15 dark:text-rose-200", "bg-teal-100 text-teal-800 dark:bg-teal-400/15 dark:text-teal-200",
  "bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-200", "bg-indigo-100 text-indigo-800 dark:bg-indigo-400/15 dark:text-indigo-200", "bg-lime-100 text-lime-800 dark:bg-lime-400/15 dark:text-lime-200",
  "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-400/15 dark:text-fuchsia-200",
];
export function personHue(name?: string | null) {
  let h = 0;
  for (const c of (name || "").toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

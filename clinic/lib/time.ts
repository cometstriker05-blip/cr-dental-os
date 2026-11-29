/** Clinic time is India time, whatever the server's clock zone. */
const TZ = "Asia/Kolkata";

export function todayIso(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function nowHm(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "16:30" → "4:30 pm" */
export function fmtTime(hm: string): string {
  const [h, m] = hm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** "2026-11-30" → "Mon, 30 Nov" */
export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }): string {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
}

export function dayLabel(iso: string): string {
  if (iso === todayIso()) return "Today";
  if (iso === todayIso(1)) return "Tomorrow";
  if (iso === todayIso(-1)) return "Yesterday";
  return fmtDate(iso);
}

export function fmtStamp(d: Date | string): string {
  return new Date(d).toLocaleString("en-IN", { timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function fmtClock(d: Date | string): string {
  return new Date(d).toLocaleTimeString("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
}

/** All bookable slots for a day from "09:30-13:00,16:00-20:30". */
export function slotsFor(openTimes: string, minutes: number): string[] {
  const out: string[] = [];
  for (const span of openTimes.split(",")) {
    const [a, b] = span.trim().split("-");
    if (!a || !b) continue;
    const toMin = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
    for (let t = toMin(a); t + minutes <= toMin(b); t += minutes) {
      out.push(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
    }
  }
  return out;
}

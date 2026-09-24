/**
 * One place for how money, dates and times look across the app — Indian
 * conventions (₹1,25,000; 24 Sep 2026; 4:30 pm).
 *
 * Appointment start/end times arrive as clinic wall-clock ("2026-09-24T16:30:00")
 * and audit timestamps as UTC ("...Z"); `new Date()` reads both correctly.
 */

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatINR(amount: number | null | undefined, { paise = false } = {}) {
  const n = Number(amount) || 0;
  return (paise ? inrPaise : inr).format(n);
}

function toDate(value: string | Date) {
  return value instanceof Date ? value : new Date(value);
}

export function formatDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  return toDate(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function formatTime(value: string | Date | null | undefined) {
  if (!value) return "—";
  return toDate(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return "—";
  return `${formatDate(value)}, ${formatTime(value)}`;
}

/** "Today", "Tomorrow", "Yesterday", weekday within a week, else the date. */
export function dayLabel(value: string | Date) {
  const d = toDate(value);
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(d) - startOf(today)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1 && diff < 7) return d.toLocaleDateString("en-IN", { weekday: "long" });
  return formatDate(d);
}

/** Local YYYY-MM-DD (not toISOString, which is UTC and can roll the day over). */
export function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(d: Date) {
  return `${dateKey(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function ageFrom(dob: string | null | undefined) {
  if (!dob) return null;
  const b = new Date(dob);
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

export function titleCase(s: string | null | undefined) {
  return (s || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Digits only, for tel:/wa.me links. Assumes India (+91) for 10-digit numbers. */
export function phoneForLinks(phone: string | null | undefined) {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

export function firstName(name: string | null | undefined) {
  const parts = (name || "").replace(/^(dr\.?|mr\.?|mrs\.?|ms\.?)\s+/i, "").trim().split(/\s+/);
  return parts[0] || "";
}

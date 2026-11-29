export const inr = (n: number) => "₹" + Math.round(n || 0).toLocaleString("en-IN");

/** Indian mobile numbers are stored as 10 digits. */
export function normPhone(s: string): string {
  const d = (s || "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export function fmtPhone(p: string): string {
  return p.length === 10 ? `${p.slice(0, 5)} ${p.slice(5)}` : p;
}

export function initials(name: string): string {
  const parts = name.replace(/\(.*?\)/g, "").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function sexLabel(s?: string | null): string {
  return s === "M" ? "Male" : s === "F" ? "Female" : s ? "Other" : "";
}

export function token(len = 22): string {
  const a = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => a[b % a.length]).join("");
}

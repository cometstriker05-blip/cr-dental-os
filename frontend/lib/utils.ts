import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Rupees, always in Indian digit grouping (₹1,40,104.46 — not ₹140,104.46).
 * Bare toLocaleString() follows the *browser's* locale, so the same figure
 * rendered differently on different machines.
 *
 * Pass decimals: false for headline figures where paise are just noise.
 */
export function inr(n: unknown, { decimals = true }: { decimals?: boolean } = {}) {
  const v = Number(n)
  const safe = Number.isFinite(v) ? v : 0
  return (
    "₹" +
    safe.toLocaleString("en-IN", {
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    })
  )
}

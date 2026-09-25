/** Two-letter initials on a neutral disc. Names carry the identity; the avatar just anchors the row. */
export function initialsOf(name?: string | null) {
  if (!name) return "";
  const parts = name.replace(/^Dr\.?\s+/i, "").replace(/\(.*?\)/g, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export default function Avatar({ name, size = 32, className = "" }: { name?: string | null; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-flex items-center justify-center rounded-full bg-ink/[0.06] text-ink/70 font-medium shrink-0 select-none ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) }}
    >
      {initialsOf(name)}
    </span>
  );
}

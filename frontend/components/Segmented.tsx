"use client";

/** Tabs/toggles. Selection is ink-on-surface, so brand red stays reserved for primary actions. */
export default function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly (readonly [T, React.ReactNode])[];
  label: string;
  size?: "sm" | "md";
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-ink/[0.05] p-0.5">
      {options.map(([v, text]) => {
        const on = v === value;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(v)}
            className={`rounded-md font-medium transition-colors whitespace-nowrap ${size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"} ${
              on ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink"
            }`}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

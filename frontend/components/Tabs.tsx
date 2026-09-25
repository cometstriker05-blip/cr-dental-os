"use client";

/** Section tabs: a row of labels over a hairline, the current one underlined in ink. */
export default function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  label,
  className = "",
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: readonly (readonly [T, React.ReactNode, (number | null)?])[];
  label: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={`flex gap-5 border-b border-line overflow-x-auto ${className}`}>
      {tabs.map(([v, text, count]) => {
        const on = v === value;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(v)}
            className={`text-sm pb-2.5 -mb-px border-b-2 whitespace-nowrap transition-colors ${on ? "border-ink text-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}
          >
            {text}
            {count != null && count > 0 && <span className="ml-1.5 text-faint tabular-nums">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

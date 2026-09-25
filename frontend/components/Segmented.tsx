"use client";

/** Tabs/toggles: a recessed track with the chosen option raised onto it. */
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
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-ink/[0.045] p-[3px] gap-px">
      {options.map(([v, text]) => {
        const on = v === value;
        return (
          <button
            key={v}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(v)}
            className={`rounded-md font-medium transition-colors whitespace-nowrap ${size === "sm" ? "h-6 px-2 text-xs" : "h-7 px-2.5 text-[13px]"} ${
              on ? "bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)] dark:bg-ink/[0.12]" : "text-muted hover:text-ink"
            }`}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

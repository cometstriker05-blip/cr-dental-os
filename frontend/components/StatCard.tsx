import Link from "next/link";

type Tone = "accent" | "primary" | "success" | "warning" | "danger" | "clinical";

const DOT: Record<Tone, string> = {
  accent: "bg-accent",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  clinical: "bg-clinical",
};

/** A single figure with a label. Figures use the mono face so columns of numbers align. */
export default function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "clinical",
  href,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: React.ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-[11px] uppercase tracking-[0.12em] text-muted font-medium flex items-center gap-2">
          <span className={`w-1.5 h-1.5 rounded-full ${DOT[tone]}`} aria-hidden />
          {label}
        </p>
        {icon && <span className="text-muted/70" aria-hidden>{icon}</span>}
      </div>
      <p className="font-mono text-2xl sm:text-[1.7rem] font-medium text-ink tracking-tight tabular-nums break-words leading-none" title={value}>
        {value}
      </p>
      {sub && <p className="text-xs text-muted mt-2 break-words">{sub}</p>}
    </>
  );
  const base = "block border border-line rounded-xl bg-surface px-5 py-4 transition-colors";
  if (href) {
    return (
      <Link href={href} className={`${base} hover:border-clinical/40`} aria-label={`${label}: ${value}`}>
        {inner}
      </Link>
    );
  }
  return <div className={base}>{inner}</div>;
}

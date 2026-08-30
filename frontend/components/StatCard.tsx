import Link from "next/link";

type Tone = "accent" | "primary" | "success" | "warning" | "danger" | "clinical";

const BAR: Record<Tone, string> = {
  accent: "bg-accent",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  clinical: "bg-clinical",
};

const ICON_BG: Record<Tone, string> = {
  accent: "bg-accent/10 text-accent",
  primary: "bg-primary/10 text-primary",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-danger/10 text-danger",
  clinical: "bg-clinical/10 text-clinical",
};

export default function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "accent",
  href,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: React.ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const interactive = href
    ? "hover:shadow-panel hover:-translate-y-0.5 cursor-pointer"
    : "hover:shadow-panel hover:-translate-y-0.5";
  const inner = (
    <>
      <span className={`absolute left-0 top-0 bottom-0 w-1 ${BAR[tone]}`} />
      <div className="flex items-center gap-2 mb-1">
        {icon && (
          <span className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${ICON_BG[tone]}`}>
            {icon}
          </span>
        )}
        <p className="text-xs uppercase tracking-wide text-muted font-medium">{label}</p>
      </div>
      {/* Steps down on narrow cards and wraps rather than running past the
          rounded edge — a lakh-scale rupee figure overflowed at a fixed 3xl.
          tabular-nums keeps columns of figures aligned. */}
      <p
        className="text-2xl sm:text-3xl font-serif font-semibold text-ink tracking-tight tabular-nums break-words"
        title={value}
      >
        {value}
      </p>
      {sub && <p className="text-xs text-muted mt-1 break-words">{sub}</p>}
      {href && (
        <span className="absolute right-4 top-4 text-muted opacity-0 group-hover:opacity-100 transition-opacity" aria-hidden="true">→</span>
      )}
    </>
  );
  const base = `group relative overflow-hidden border border-line rounded-2xl bg-surface shadow-card px-5 py-4 pl-6 transition-all duration-200 ${interactive}`;

  if (href) {
    return (
      <Link href={href} className={`block ${base}`} aria-label={`${label}: ${value}`}>
        {inner}
      </Link>
    );
  }
  return <div className={base}>{inner}</div>;
}

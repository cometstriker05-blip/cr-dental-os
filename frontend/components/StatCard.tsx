import Link from "next/link";

type Tone = "accent" | "primary" | "success" | "warning" | "danger" | "clinical";

const VALUE_TONE: Partial<Record<Tone, string>> = {
  warning: "text-warning",
  danger: "text-danger",
};

/**
 * One figure with a plain-language label, in the manner of a finance dashboard:
 * the number is the loudest thing, the label is quiet, nothing is decorated.
 * Tone only colours the figure when it's a problem (money owed, stock out).
 */
export default function StatCard({
  label,
  value,
  sub,
  tone,
  href,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: Tone;
  href?: string;
}) {
  const inner = (
    <>
      <p className="text-[13px] text-muted">{label}</p>
      <p
        className={`mt-1.5 text-[1.5rem] leading-none font-semibold tracking-[-0.02em] tabular-nums break-words ${(tone && VALUE_TONE[tone]) || "text-ink"}`}
        title={value}
      >
        {value}
      </p>
      {sub && <p className="text-xs text-muted mt-2 break-words">{sub}</p>}
    </>
  );
  const base = "block border border-line rounded-xl bg-surface px-4 py-3.5";
  if (href) {
    return (
      <Link href={href} className={`${base} group hover:border-lineStrong hover:bg-paper/40`} aria-label={`${label}: ${value}`}>
        {inner}
      </Link>
    );
  }
  return <div className={base}>{inner}</div>;
}

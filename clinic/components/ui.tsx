import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { initials } from "@/lib/format";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "brand" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-ink-2 shadow-[0_1px_0_rgb(255_255_255/0.08)_inset]",
  brand: "bg-brand text-white hover:bg-brand-ink",
  secondary: "bg-surface text-ink border border-line-strong hover:bg-sunken",
  ghost: "text-ink-2 hover:bg-sunken",
  danger: "bg-surface text-red border border-line-strong hover:bg-red-soft",
};
const SIZES = { sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg", md: "h-10 px-4 text-sm gap-2 rounded-lg", lg: "h-12 px-5 text-[15px] gap-2 rounded-xl" };

export function buttonClass(variant: Variant = "secondary", size: keyof typeof SIZES = "md") {
  return cx("inline-flex items-center justify-center font-medium whitespace-nowrap select-none transition-colors disabled:opacity-45 disabled:pointer-events-none", VARIANTS[variant], SIZES[size]);
}

export function Button({ variant = "secondary", size = "md", className, ...p }: ComponentProps<"button"> & { variant?: Variant; size?: keyof typeof SIZES }) {
  return <button {...p} className={cx(buttonClass(variant, size), className)} />;
}

export function LinkButton({ variant = "secondary", size = "md", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: keyof typeof SIZES }) {
  return <Link {...p} className={cx(buttonClass(variant, size), className)} />;
}

type Tone = "neutral" | "brand" | "amber" | "red" | "green" | "blue";
const TONES: Record<Tone, string> = {
  neutral: "bg-sunken text-muted",
  brand: "bg-brand-soft text-brand-ink",
  amber: "bg-amber-soft text-amber",
  red: "bg-red-soft text-red",
  green: "bg-green-soft text-green",
  blue: "bg-blue-soft text-blue",
};
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 h-[22px] px-2 rounded-md text-xs font-medium whitespace-nowrap", TONES[tone], className)}>{children}</span>;
}

export function Card({ className, children, ...p }: ComponentProps<"div">) {
  return <div {...p} className={cx("bg-surface rounded-[var(--radius-card)] shadow-card", className)}>{children}</div>;
}

export function CardHeader({ title, action, sub }: { title: ReactNode; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {sub && <p className="text-[13px] text-muted mt-0.5">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, sub, actions, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6">
      {back && <Link href={back.href} className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink mb-2">← {back.label}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.015em] text-ink">{title}</h1>
          {sub && <p className="text-sm text-muted mt-1">{sub}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
      </div>
    </header>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("flex flex-col gap-1.5", className)}>
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <p className="text-[13px] text-muted mt-1 max-w-sm mx-auto">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const AV = ["#e7f2f0:#0b544e", "#eaf1fc:#1d4f99", "#fbf1df:#7a4800", "#f3ecfb:#5b3a91", "#fcebe9:#8f1d14", "#ecf3e6:#3c6320"];
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [bg, fg] = AV[h % AV.length].split(":");
  return (
    <span aria-hidden className="inline-grid place-items-center rounded-full font-semibold shrink-0"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size * 0.36 }}>
      {initials(name)}
    </span>
  );
}

export function Alerts({ alerts, size = "md" }: { alerts: string[]; size?: "sm" | "md" }) {
  if (!alerts?.length) return null;
  return (
    <div className={cx("flex flex-wrap gap-1.5", size === "md" && "")}>
      {alerts.map((a) => <Badge key={a} tone="red">{a}</Badge>)}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="text-[22px] font-semibold tracking-[-0.01em] tnum mt-0.5">{value}</p>
      {sub && <p className="text-xs text-muted mt-0.5">{sub}</p>}
    </div>
  );
}

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  awaiting_form: { label: "Waiting for form", tone: "amber" },
  requested: { label: "To confirm", tone: "amber" },
  confirmed: { label: "Confirmed", tone: "neutral" },
  arrived: { label: "Waiting", tone: "blue" },
  in_chair: { label: "With doctor", tone: "brand" },
  done: { label: "Done", tone: "green" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  no_show: { label: "No-show", tone: "red" },
};
export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: "neutral" as Tone };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

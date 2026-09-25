import type { LucideIcon } from "lucide-react";

/** Quiet empty state: a faint glyph, one line of what's missing, one line of what to do. */
export default function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  compact,
}: {
  icon?: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center text-center px-6 ${compact ? "py-8" : "py-14"}`}>
      {Icon && <Icon size={22} strokeWidth={1.5} className="text-faint mb-3" aria-hidden />}
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <p className="text-sm text-muted mt-1 max-w-sm">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

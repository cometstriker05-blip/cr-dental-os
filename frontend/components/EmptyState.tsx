import type { LucideIcon } from "lucide-react";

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
      {Icon && (
        <span className="w-11 h-11 rounded-full bg-clinical/10 text-clinical flex items-center justify-center mb-3">
          <Icon size={20} strokeWidth={1.75} />
        </span>
      )}
      <p className="text-sm font-medium text-ink">{title}</p>
      {children && <p className="text-sm text-muted mt-1 max-w-sm">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Every screen opens the same way: a small mono eyebrow (where you are / when),
 * a confident display title, an optional one-line description, and actions.
 */
export default function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-7">
      <div className="min-w-0">
        {eyebrow && (
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-clinical mb-2">{eyebrow}</p>
        )}
        <h1 className="font-display text-[1.75rem] md:text-[2rem] leading-tight font-semibold text-ink">{title}</h1>
        {description && <p className="text-sm text-muted mt-1.5 max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}

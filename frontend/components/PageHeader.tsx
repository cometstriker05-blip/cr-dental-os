/**
 * Page title row: title (plus an optional short line of context) on the left,
 * the page's actions on the right. Deliberately plain — the content is the page.
 * `eyebrow` is accepted for older call sites and shown only as muted context.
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
  void eyebrow;
  return (
    <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
      <div className="min-w-0">
        <h1 className="text-[1.375rem] leading-7 font-semibold tracking-[-0.018em] text-ink">{title}</h1>
        {description && <p className="text-sm text-muted mt-0.5 max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}

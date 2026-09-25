"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  FEATURES,
  FEATURE_CATEGORIES,
  categoryById,
  type Tone,
} from "@/lib/features";

const TONE_CHIP: Record<Tone, string> = {
  primary: "bg-clinical/10 text-clinical border-primary/30",
  clinical: "bg-clinical/10 text-clinical border-clinical/30",
  accent: "bg-accent/10 text-accent border-accent/30",
  success: "bg-success/10 text-success border-success/30",
  warning: "bg-warning/10 text-warning border-warning/30",
  danger: "bg-danger/10 text-danger border-danger/30",
};

const TONE_DOT: Record<Tone, string> = {
  primary: "bg-primary",
  clinical: "bg-clinical",
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

export default function FeaturesPage() {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  function toggleCategory(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FEATURES.filter((f) => {
      const inCat = selected.length === 0 || selected.includes(f.category);
      if (!inCat) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        (f.keywords || []).some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [query, selected]);

  const grouped = useMemo(() => {
    return FEATURE_CATEGORIES.map((cat) => ({
      cat,
      items: filtered.filter((f) => f.category === cat.id),
    })).filter((g) => g.items.length > 0);
  }, [filtered]);

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-4xl md:text-5xl font-serif font-semibold text-ink tracking-tight mb-2 leading-[1.05]">Feature Catalog</h2>
        <p className="text-sm text-muted">
          Everything your clinic OS can do — {FEATURES.length} tools across {FEATURE_CATEGORIES.length} categories.
          Filter by category or search to jump straight in.
        </p>
      </div>

      <label htmlFor="feature-search" className="sr-only">Search features</label>
      <input
        id="feature-search"
        placeholder="Search features, e.g. “invoice”, “reminder”, “low stock”…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full border border-line rounded-lg px-4 py-2.5 text-sm mb-4 bg-surface shadow-card focus:outline-none focus:ring-2 focus:ring-clinical/30"
      />

      <div className="flex flex-wrap gap-2 mb-6" role="group" aria-label="Filter by category">
        <button
          onClick={() => setSelected([])}
          aria-pressed={selected.length === 0}
          className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
            selected.length === 0
              ? "bg-ink text-paper border-ink"
              : "border-line text-muted hover:text-ink hover:border-muted"
          }`}
        >
          All
        </button>
        {FEATURE_CATEGORIES.map((cat) => {
          const active = selected.includes(cat.id);
          return (
            <button
              key={cat.id}
              onClick={() => toggleCategory(cat.id)}
              aria-pressed={active}
              className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
                active ? TONE_CHIP[cat.tone] : "border-line text-muted hover:text-ink hover:border-muted"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${TONE_DOT[cat.tone]}`} />
              {cat.label}
            </button>
          );
        })}
      </div>

      {grouped.length === 0 && (
        <div className="border border-line rounded-xl bg-surface shadow-card px-6 py-12 text-center">
          <p className="text-sm text-muted">No features match “{query}”.</p>
          <button onClick={() => { setQuery(""); setSelected([]); }} className="text-sm text-clinical hover:underline mt-2">
            Clear filters
          </button>
        </div>
      )}

      <div className="space-y-8">
        {grouped.map(({ cat, items }) => (
          <section key={cat.id} aria-labelledby={`cat-${cat.id}`}>
            <div className="flex items-center gap-2 mb-3">
              <span className={`w-2 h-2 rounded-full ${TONE_DOT[cat.tone]}`} />
              <h3 id={`cat-${cat.id}`} className="text-sm font-semibold text-ink">{cat.label}</h3>
              <span className="text-xs text-muted">· {cat.blurb}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {items.map((f) => (
                <Link
                  key={f.href}
                  href={f.href}
                  className="group relative flex flex-col border border-line rounded-xl bg-surface shadow-card p-4 hover:shadow-panel hover:-translate-y-0.5 transition-all duration-200 focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <div className="flex items-start justify-between mb-2">
                    <span className="text-2xl" aria-hidden="true">{f.icon}</span>
                    {f.badge && (
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${TONE_CHIP[categoryById(f.category)!.tone]}`}>
                        {f.badge}
                      </span>
                    )}
                  </div>
                  <p className="font-medium text-ink text-sm mb-1 group-hover:text-clinical transition-colors">{f.title}</p>
                  <p className="text-xs text-muted leading-relaxed flex-1">{f.description}</p>
                  {f.actions && f.actions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-line">
                      {f.actions.map((a) => (
                        <span
                          key={a.label}
                          className="text-[11px] text-primary bg-primary/5 px-2 py-0.5 rounded-md"
                        >
                          {a.label}
                        </span>
                      ))}
                    </div>
                  )}
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

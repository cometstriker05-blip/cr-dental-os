"use client";

import { useEffect, useState } from "react";

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["⌘", "K"], label: "Open command palette / search" },
  { keys: ["?"], label: "Show this shortcuts help" },
  { keys: ["G", "D"], label: "Go to Dashboard" },
  { keys: ["G", "P"], label: "Go to Patients" },
  { keys: ["G", "A"], label: "Go to Reservations" },
  { keys: ["G", "F"], label: "Go to Feature Catalog" },
  { keys: ["Esc"], label: "Close any dialog" },
];

export function useShortcutsHelp() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if (!typing && e.key === "?") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { open, setOpen };
}

export default function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center px-4 bg-ink/40 backdrop-blur-sm animate-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-line bg-surface shadow-panel overflow-hidden animate-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-line flex items-center justify-between">
          <h3 className="text-base font-medium text-ink">Keyboard shortcuts</h3>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink text-lg leading-none">×</button>
        </div>
        <ul className="p-3">
          {SHORTCUTS.map((s) => (
            <li key={s.label} className="flex items-center justify-between px-2 py-2 text-sm">
              <span className="text-ink">{s.label}</span>
              <span className="flex items-center gap-1">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="min-w-[1.5rem] text-center text-[11px] font-medium text-muted border border-line rounded px-1.5 py-0.5 bg-paper"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

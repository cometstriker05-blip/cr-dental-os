"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { AI_ENABLED } from "@/lib/config";

// Scribble works without an AI key (on-device fallback), so it stays listed.
const AI_HREFS = new Set(["/voice-calls"]);

type Cmd = {
  id: string;
  label: string;
  hint?: string;
  group: string;
  action: () => void;
};

const NAV: { label: string; href: string; group: string; adminOnly?: boolean }[] = [
  { label: "Dashboard", href: "/", group: "Navigate" },
  { label: "Reservations", href: "/appointments", group: "Navigate" },
  { label: "New appointment", href: "/appointments?new=1", group: "Create" },
  { label: "Patients", href: "/patients", group: "Navigate" },
  { label: "New patient", href: "/patients?new=1", group: "Create" },
  { label: "Billing", href: "/billing", group: "Navigate" },
  { label: "New invoice", href: "/billing?new=1", group: "Create" },
  { label: "Unpaid invoices", href: "/billing?filter=outstanding", group: "Navigate" },
  { label: "Lab work", href: "/lab", group: "Navigate" },
  { label: "Waitlist", href: "/waitlist", group: "Navigate" },
  { label: "Purchases", href: "/purchases", group: "Navigate" },
  { label: "Stock", href: "/stocks", group: "Navigate" },
  { label: "Recall due", href: "/recalls", group: "Navigate" },
  { label: "Recall & Referrals", href: "/crm", group: "Navigate" },
  { label: "AI voice calls", href: "/voice-calls", group: "Navigate" },
  { label: "Staff", href: "/staff", group: "Navigate", adminOnly: true },
  { label: "Attendance & leave", href: "/hr", group: "Navigate" },
  { label: "Branches", href: "/branches", group: "Navigate", adminOnly: true },
  { label: "My account & password", href: "/account", group: "Navigate" },
  { label: "Settings", href: "/settings", group: "Navigate" },
  { label: "Feature catalog", href: "/features", group: "Navigate" },
];

export function useCommandPalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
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

export default function CommandPalette({
  open,
  onClose,
  me,
}: {
  open: boolean;
  onClose: () => void;
  me?: any;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [patients, setPatients] = useState<any[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  // Live patient search (debounced)
  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setPatients([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .listPatients(query.trim())
        .then((res) => setPatients(res.slice(0, 6)))
        .catch(() => setPatients([]));
    }, 180);
    return () => clearTimeout(t);
  }, [query, open]);

  const commands = useMemo<Cmd[]>(() => {
    const q = query.trim().toLowerCase();
    const nav: Cmd[] = NAV
      .filter((n) => AI_ENABLED || !AI_HREFS.has(n.href))
      .filter((n) => !n.adminOnly || me?.role === "admin")
      .filter((n) => !q || n.label.toLowerCase().includes(q))
      .map((n) => ({
      id: "nav:" + n.href,
      label: n.label,
      group: n.group,
      hint: n.href,
      action: () => {
        router.push(n.href);
        onClose();
      },
    }));
    const pat: Cmd[] = patients.map((p) => ({
      id: "pat:" + p.id,
      label: p.full_name,
      hint: p.phone || "patient",
      group: "Patients",
      action: () => {
        router.push(`/patients/${p.id}`);
        onClose();
      },
    }));
    return [...pat, ...nav];
  }, [query, patients, router, onClose, me]);

  useEffect(() => {
    setActive(0);
  }, [query, patients.length]);

  if (!open) return null;

  const groups = commands.reduce<Record<string, Cmd[]>>((acc, c) => {
    (acc[c.group] ||= []).push(c);
    return acc;
  }, {});
  const flat = commands;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      flat[active]?.action();
    }
  }

  let runningIndex = -1;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center pt-[12vh] px-4 bg-ink/40 backdrop-blur-sm animate-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-line bg-surface shadow-panel overflow-hidden animate-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 border-b border-line">
          <span className="text-muted" aria-hidden="true">⌘</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search patients or jump to a page…"
            aria-label="Search patients or jump to a page"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            className="flex-1 bg-transparent py-3.5 text-sm text-ink placeholder:text-muted focus:outline-none"
          />
          <kbd className="text-[10px] text-muted border border-line rounded px-1.5 py-0.5">ESC</kbd>
        </div>

        <div className="max-h-[52vh] overflow-y-auto py-2" id="command-list" role="listbox" aria-label="Results">
          {flat.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-muted">No matches.</p>
          )}
          {Object.entries(groups).map(([group, items]) => (
            <div key={group} className="mb-1">
              <p className="px-4 pt-2 pb-1 text-[10px] uppercase tracking-wider text-muted">
                {group}
              </p>
              {items.map((c) => {
                runningIndex++;
                const isActive = runningIndex === active;
                const idx = runningIndex;
                return (
                  <button
                    key={c.id}
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActive(idx)}
                    onClick={c.action}
                    className={`w-full flex items-center justify-between px-4 py-2.5 text-left text-sm ${
                      isActive ? "bg-clinical/10 text-clinical" : "text-ink hover:bg-paper"
                    }`}
                  >
                    <span>{c.label}</span>
                    {c.hint && <span className="text-xs text-muted">{c.hint}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

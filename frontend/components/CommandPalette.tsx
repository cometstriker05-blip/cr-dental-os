"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BellRing, Building2, MessageSquareText, CalendarCheck, CalendarDays, CalendarPlus, ChartColumn, CornerDownLeft, FlaskConical, Hourglass, House,
  Package, PenLine, PhoneCall, ReceiptIndianRupee, Search, Settings, UserCog, UserPlus, UserRound, Users, type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/api";
import { AI_ENABLED } from "@/lib/config";

type Cmd = { id: string; label: string; hint?: string; group: string; icon: LucideIcon; action: () => void };

type Entry = { label: string; href: string; group: "Create" | "Go to"; icon: LucideIcon; roles?: string[]; ai?: boolean; keywords?: string };

const ENTRIES: Entry[] = [
  { label: "New appointment", href: "/appointments?new=1", group: "Create", icon: CalendarPlus, keywords: "book visit" },
  { label: "New patient", href: "/patients?new=1", group: "Create", icon: UserPlus, keywords: "register" },
  { label: "New invoice", href: "/billing?new=1", group: "Create", icon: ReceiptIndianRupee, roles: ["admin", "receptionist"], keywords: "bill payment" },
  { label: "Assistant", href: "/assistant", group: "Go to", icon: House, keywords: "ai jarvis voice home" },
  { label: "My patients", href: "/queue", group: "Go to", icon: House, roles: ["admin", "doctor"], keywords: "queue waiting chair" },
  { label: "Today", href: "/today", group: "Go to", icon: House, roles: ["admin", "receptionist"], keywords: "dashboard schedule" },
  { label: "Appointments", href: "/appointments", group: "Go to", icon: CalendarDays, keywords: "calendar schedule" },
  { label: "Patients", href: "/patients", group: "Go to", icon: Users },
  { label: "Billing", href: "/billing", group: "Go to", icon: ReceiptIndianRupee, roles: ["admin", "receptionist"], keywords: "invoices payments" },
  { label: "Unpaid invoices", href: "/billing?filter=outstanding", group: "Go to", icon: ReceiptIndianRupee, roles: ["admin", "receptionist"], keywords: "dues outstanding balance" },
  { label: "Lab work", href: "/lab", group: "Go to", icon: FlaskConical, keywords: "crown denture" },
  { label: "Waitlist", href: "/waitlist", group: "Go to", icon: Hourglass, roles: ["admin", "receptionist"] },
  { label: "Recalls", href: "/recalls", group: "Go to", icon: BellRing, roles: ["admin", "receptionist"], keywords: "check-up reminders referrals campaigns" },
  { label: "Inventory", href: "/stocks", group: "Go to", icon: Package, roles: ["admin"], keywords: "stock suppliers orders" },
  { label: "Reports", href: "/reports", group: "Go to", icon: ChartColumn, roles: ["admin", "doctor"], keywords: "revenue export" },
  { label: "Paper diary", href: "/scribble", group: "Go to", icon: PenLine, roles: ["admin", "receptionist"], keywords: "scribble" },
  { label: "AI calls", href: "/voice-calls", group: "Go to", icon: PhoneCall, roles: ["admin", "receptionist"], ai: true },
  { label: "Staff", href: "/staff", group: "Go to", icon: UserCog, roles: ["admin"], keywords: "doctors users" },
  { label: "Attendance & leave", href: "/hr", group: "Go to", icon: CalendarCheck, roles: ["admin"] },
  { label: "Branches", href: "/branches", group: "Go to", icon: Building2, roles: ["admin"] },
  { label: "Settings", href: "/settings", group: "Go to", icon: Settings, roles: ["admin"], keywords: "clinic profile gstin" },
  { label: "Account & password", href: "/account", group: "Go to", icon: UserRound },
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

export default function CommandPalette({ open, onClose, me, onAsk }: { open: boolean; onClose: () => void; me?: any; onAsk?: (q: string) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [patients, setPatients] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  // Live patient search, debounced.
  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setPatients([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      api.listPatients(query.trim())
        .then((res) => setPatients(res.slice(0, 6)))
        .catch(() => setPatients([]))
        .finally(() => setSearching(false));
    }, 180);
    return () => clearTimeout(t);
  }, [query, open]);

  // Built in display order, so the highlighted row is always the one Enter opens.
  const commands = useMemo<Cmd[]>(() => {
    const q = query.trim().toLowerCase();
    const go = (href: string) => () => { router.push(href); onClose(); };
    const pat: Cmd[] = patients.map((p) => ({
      id: "pat:" + p.id, label: p.full_name, hint: p.phone, group: "Patients", icon: UserRound, action: go(`/patients/${p.id}`),
    }));
    const visible = ENTRIES
      .filter((e) => AI_ENABLED || !e.ai)
      .filter((e) => !e.roles || (me && e.roles.includes(me.role)))
      .filter((e) => !q || `${e.label} ${e.keywords || ""}`.toLowerCase().includes(q));
    const byGroup = (g: Entry["group"]) => visible.filter((e) => e.group === g).map((e) => ({
      id: "nav:" + e.href, label: e.label, group: g, icon: e.icon, action: go(e.href),
    }));
    // A sentence is probably a request, not a search: offer it to the assistant first.
    const ask: Cmd[] = onAsk && q.length > 2
      ? [{ id: "ask", label: `Ask the assistant: “${query.trim()}”`, group: "Assistant", icon: MessageSquareText, action: () => onAsk(query.trim()) }]
      : [];
    const results = [...pat, ...byGroup("Create"), ...byGroup("Go to")];
    return q.split(/\s+/).length >= 3 || results.length === 0 ? [...ask, ...results] : [...results, ...ask];
  }, [query, patients, router, onClose, me, onAsk]);

  useEffect(() => { setActive(0); }, [query, patients.length]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, commands.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); commands[active]?.action(); }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center pt-[12vh] px-4 bg-black/25 dark:bg-black/60 animate-fade"
      onClick={onClose} role="dialog" aria-modal="true" aria-label="Search">
      <div className="w-full max-w-[560px] rounded-xl border border-line bg-surface shadow-panel overflow-hidden animate-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2.5 px-4 border-b border-line">
          <Search size={16} className="text-faint shrink-0" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search patients by name or phone, or type a page"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            className="flex-1 bg-transparent h-12 text-[15px] text-ink placeholder:text-faint !border-0 !shadow-none focus:outline-none"
          />
          {searching && <span className="text-xs text-faint">Searching…</span>}
        </div>

        <div ref={listRef} className="max-h-[min(52vh,420px)] overflow-y-auto p-1.5" id="command-list" role="listbox" aria-label="Results">
          {commands.length === 0 && !searching && (
            <p className="px-3 py-8 text-center text-sm text-muted">
              {query.trim().length >= 2 ? `No patient or page matches “${query.trim()}”.` : "Nothing to show."}
            </p>
          )}
          {commands.map((c, i) => (
            <div key={c.id}>
              {(i === 0 || commands[i - 1].group !== c.group) && (
                <p className="px-2.5 pt-2.5 pb-1 text-xs font-medium text-faint">{c.group}</p>
              )}
              <button
                data-index={i}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => setActive(i)}
                onClick={c.action}
                className={`w-full flex items-center gap-3 px-2.5 h-9 rounded-md text-left text-sm ${i === active ? "bg-ink/[0.06] text-ink" : "text-ink/85"}`}
              >
                <c.icon size={16} strokeWidth={1.75} className="text-muted shrink-0" />
                <span className="flex-1 truncate">{c.label}</span>
                {c.hint && <span className="text-[13px] text-faint tabular-nums">{c.hint}</span>}
                {i === active && <CornerDownLeft size={14} className="text-faint" aria-hidden />}
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 px-4 h-9 border-t border-line text-xs text-faint">
          <span><kbd className="font-sans">↑↓</kbd> to move</span>
          <span><kbd className="font-sans">Enter</kbd> to open</span>
          <span><kbd className="font-sans">Esc</kbd> to close</span>
        </div>
      </div>
    </div>
  );
}

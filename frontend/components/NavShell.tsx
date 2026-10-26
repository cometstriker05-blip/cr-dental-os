"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BellRing, Building2, CalendarCheck, CalendarDays, ChartColumn, ChevronsUpDown, FlaskConical,
  Hourglass, House, Keyboard, MessageSquareText, Lock, LogOut, Menu, Moon, Package, PenLine, PhoneCall, Plus, ReceiptIndianRupee, Search,
  Settings, Sun, UserCog, UserRound, Users, type LucideIcon,
} from "lucide-react";
import { clearToken, api } from "@/lib/api";
import { useTheme } from "@/components/ThemeProvider";
import { LogoMark } from "@/components/Logo";
import CommandPalette, { useCommandPalette } from "@/components/CommandPalette";
import Assistant from "@/components/Assistant";
import ShortcutsHelp, { useShortcutsHelp } from "@/components/ShortcutsHelp";
import { AI_ENABLED } from "@/lib/config";
import { getClinic, onClinicChange, setClinic } from "@/lib/clinic";

// Reachable without signing in; rendered without the app chrome.
const PUBLIC_PATHS = new Set(["/login", "/forgot-password", "/reset-password", "/platform"]);

type NavItem = { href: string; label: string; icon: LucideIcon; roles?: string[]; hidden?: boolean };

const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Today", icon: House }] },
  {
    label: "Daily",
    items: [
      { href: "/appointments", label: "Appointments", icon: CalendarDays },
      { href: "/patients", label: "Patients", icon: Users },
      { href: "/billing", label: "Billing", icon: ReceiptIndianRupee },
      { href: "/lab", label: "Lab work", icon: FlaskConical },
      { href: "/waitlist", label: "Waitlist", icon: Hourglass },
    ],
  },
  {
    label: "Practice",
    items: [
      { href: "/recalls", label: "Recalls", icon: BellRing },
      { href: "/stocks", label: "Inventory", icon: Package },
      { href: "/reports", label: "Reports", icon: ChartColumn, roles: ["admin", "doctor"] },
      { href: "/scribble", label: "Handwritten diary", icon: PenLine },
      { href: "/voice-calls", label: "AI calls", icon: PhoneCall, hidden: !AI_ENABLED },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/staff", label: "Staff", icon: UserCog, roles: ["admin"] },
      { href: "/hr", label: "Attendance & leave", icon: CalendarCheck },
      { href: "/branches", label: "Branches", icon: Building2, roles: ["admin"] },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

/** Roles allowed on a page, taken from the same NAV entries that hide it from the menu. */
function rolesFor(pathname: string): string[] | undefined {
  for (const g of NAV) for (const it of g.items) {
    if (it.roles && it.href !== "/" && (pathname === it.href || pathname.startsWith(it.href + "/"))) return it.roles;
  }
  return undefined;
}

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

function useClinicProfile() {
  const [clinic, setLocal] = useState(getClinic());
  useEffect(() => {
    const off = onClinicChange(setLocal);
    return () => { off(); };
  }, []);
  return clinic;
}

function UserMenu({ me, onNavigate, onHelp }: { me: any; onNavigate?: () => void; onHelp: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { theme, toggle } = useTheme();
  const item = "w-full flex items-center gap-2.5 px-2.5 h-8 rounded-md text-sm text-ink hover:bg-ink/[0.05] text-left";
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="w-full flex items-center gap-2.5 px-2 h-10 rounded-md hover:bg-ink/[0.05] text-left"
      >
        <span className="w-6 h-6 rounded-full bg-ink/[0.08] text-ink flex items-center justify-center text-[11px] font-semibold shrink-0">
          {initials(me?.name)}
        </span>
        <span className="flex-1 min-w-0 leading-tight">
          <span className="block text-[13px] text-ink font-medium truncate">{me?.name || " "}</span>
          <span className="block text-xs text-muted capitalize truncate">{me?.role || " "}</span>
        </span>
        <ChevronsUpDown size={14} className="text-faint" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute bottom-full left-0 right-0 mb-1.5 z-50 rounded-lg border border-line bg-surface shadow-panel p-1 animate-pop">
            <p className="px-2.5 pt-1.5 pb-2 text-xs text-muted truncate">{me?.email}</p>
            <Link role="menuitem" href="/account" onClick={() => { setOpen(false); onNavigate?.(); }} className={item}>
              <UserRound size={15} className="text-muted" /> Account &amp; password
            </Link>
            <button role="menuitem" onClick={toggle} className={item}>
              {theme === "dark" ? <Sun size={15} className="text-muted" /> : <Moon size={15} className="text-muted" />}
              {theme === "dark" ? "Light theme" : "Dark theme"}
            </button>
            <button role="menuitem" onClick={() => { setOpen(false); onHelp(); }} className={item}>
              <Keyboard size={15} className="text-muted" /> Keyboard shortcuts
            </button>
            <div className="h-px bg-line my-1" />
            <button role="menuitem" onClick={() => { clearToken(); router.replace("/login"); }} className={item}>
              <LogOut size={15} className="text-muted" /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function initials(name?: string) {
  if (!name) return "";
  const parts = name.replace(/^Dr\.?\s+/i, "").replace(/\(.*\)/, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function Sidebar({ pathname, me, onNavigate, onSearch, onHelp, onAsk }: {
  pathname: string; me: any; onNavigate?: () => void; onSearch: () => void; onHelp: () => void; onAsk?: () => void;
}) {
  const clinic = useClinicProfile();

  return (
    <div className="flex flex-col h-full">
      <div className="px-3 pt-3 pb-2 space-y-2">
        <Link href="/" onClick={onNavigate} className="flex items-center gap-2.5 px-2 h-9 rounded-md hover:bg-ink/[0.05]">
          <LogoMark size={22} />
          <span className="text-sm font-semibold text-ink truncate">{clinic.clinic_name}</span>
        </Link>
        <div className="flex gap-1.5">
          <button
            onClick={onSearch}
            className="flex-1 min-w-0 flex items-center gap-2 h-8 px-2.5 rounded-md border border-line bg-surface text-[13px] text-faint shadow-xs hover:border-lineStrong hover:text-muted"
          >
            <Search size={14} />
            <span className="flex-1 text-left truncate">Search</span>
            <kbd className="font-sans text-2xs text-faint">Ctrl K</kbd>
          </button>
          <NewMenu me={me} compact />
        </div>
        {onAsk && (
          <button
            onClick={onAsk}
            className="w-full flex items-center gap-2 h-8 px-2.5 rounded-md text-[13px] text-ink/80 hover:bg-ink/[0.05] hover:text-ink"
          >
            <MessageSquareText size={15} strokeWidth={1.75} className="text-muted" />
            <span className="flex-1 text-left">Ask the assistant</span>
            <kbd className="font-sans text-2xs text-faint">Ctrl J</kbd>
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Primary">
        {NAV.map((group, gi) => {
          const items = group.items.filter((it) => !it.hidden && (!it.roles || (me && it.roles.includes(me.role))));
          if (items.length === 0) return null;
          return (
            <div key={gi} className={gi ? "mt-5" : "mt-1"}>
              {group.label && <p className="px-2 mb-1 text-xs font-medium text-faint">{group.label}</p>}
              <ul className="space-y-px">
                {items.map(({ href, label, icon: Icon }) => {
                  const active = isActive(pathname, href);
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={`flex items-center gap-2.5 px-2 h-8 rounded-md text-[13.5px] ${
                          active ? "bg-ink/[0.07] text-ink font-medium" : "text-ink/75 hover:bg-ink/[0.045] hover:text-ink"
                        }`}
                      >
                        <Icon size={16} strokeWidth={1.75} className={active ? "text-ink" : "text-muted"} />
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="px-3 py-2 border-t border-line">
        <UserMenu me={me} onNavigate={onNavigate} onHelp={onHelp} />
      </div>
    </div>
  );
}

function NewMenu({ me, compact }: { me: any; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const canBill = me && ["admin", "receptionist"].includes(me.role);
  const items = [
    { href: "/appointments?new=1", label: "Appointment", icon: CalendarDays },
    { href: "/patients?new=1", label: "Patient", icon: UserRound },
    ...(canBill ? [{ href: "/billing?new=1", label: "Invoice", icon: ReceiptIndianRupee }] : []),
  ];
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Create new"
        title="Create new"
        className={`h-8 rounded-md bg-primary text-onPrimary flex items-center justify-center gap-1 hover:bg-primaryDark shadow-xs ${compact ? "w-8" : "px-2.5 text-sm font-medium"}`}
      >
        <Plus size={16} strokeWidth={2} />
        {!compact && <span>New</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 mt-1.5 w-48 z-50 rounded-lg border border-line bg-surface shadow-panel p-1 animate-pop">
            <p className="px-2.5 pt-1 pb-1.5 text-xs text-muted">Create</p>
            {items.map((it) => (
              <Link role="menuitem" key={it.href} href={it.href} onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 px-2.5 h-8 rounded-md text-sm text-ink hover:bg-ink/[0.05]">
                <it.icon size={15} className="text-muted" /> {it.label}
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function NavShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { open: paletteOpen, setOpen: setPaletteOpen } = useCommandPalette();
  const { open: helpOpen, setOpen: setHelpOpen } = useShortcutsHelp();
  const [ai, setAi] = useState<{ available: boolean; private: boolean } | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [askSeed, setAskSeed] = useState<string | null>(null);

  // Ctrl+J opens the assistant (Ctrl+K stays search).
  useEffect(() => {
    if (!ai?.available) return;
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setAskOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ai?.available]);

  // "g then <key>" quick navigation (skips when typing in a field).
  useEffect(() => {
    let lastG = 0;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const now = Date.now();
      if (e.key.toLowerCase() === "g") {
        lastG = now;
        return;
      }
      if (now - lastG < 1200) {
        const dest: Record<string, string> = { t: "/", d: "/", p: "/patients", a: "/appointments", r: "/appointments", b: "/billing" };
        const to = dest[e.key.toLowerCase()];
        if (to) {
          e.preventDefault();
          router.push(to);
        }
        lastG = 0;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const isPublic = PUBLIC_PATHS.has(pathname);

  useEffect(() => {
    if (isPublic) return;
    const token = localStorage.getItem("dental_os_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    setReady(true);
    // An expired/revoked token makes api.me() 401, and lib/api sends the
    // browser back to /login on its own. Re-validating on every navigation
    // catches a session revoked in another tab.
    api.me()
      .then((user) => {
        setMe(user);
        if (user?.must_change_password && pathname !== "/change-password") router.replace("/change-password");
      })
      .catch(() => {});
  }, [pathname, router, isPublic]);

  useEffect(() => {
    if (ready) api.getClinicProfile().then(setClinic).catch(() => {});
  }, [ready]);

  useEffect(() => {
    if (me && me.role !== "patient") api.aiStatus().then(setAi).catch(() => setAi(null));
  }, [me]);

  const openAsk = ai?.available ? (seed?: string) => { setAskSeed(seed || null); setAskOpen(true); } : undefined;

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (isPublic) return <>{children}</>;
  if (!ready) return null;
  // Full-screen, no navigation: the account must set its own password first.
  if (pathname === "/change-password") return <>{children}</>;

  return (
    <div className="min-h-screen bg-paper">
      <a href="#main-content" className="sr-only focusable">Skip to main content</a>

      <aside className="fixed inset-y-0 left-0 w-[232px] hidden lg:block z-40" aria-label="Sidebar">
        <Sidebar pathname={pathname} me={me} onSearch={() => setPaletteOpen(true)} onHelp={() => setHelpOpen(true)}
          onAsk={openAsk && (() => openAsk())} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/30 animate-fade" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-[264px] bg-paper border-r border-line animate-in" aria-label="Sidebar">
            <Sidebar pathname={pathname} me={me} onNavigate={() => setMobileOpen(false)}
              onSearch={() => { setMobileOpen(false); setPaletteOpen(true); }} onHelp={() => setHelpOpen(true)}
              onAsk={openAsk && (() => { setMobileOpen(false); openAsk(); })} />
          </aside>
        </div>
      )}

      {/* The work surface: a white panel inset from the canvas on desktop, full-bleed on phones. */}
      <div className="lg:pl-[232px] lg:py-2 lg:pr-2 min-h-screen">
        <div className="bg-surface min-h-screen lg:min-h-[calc(100vh-1rem)] lg:rounded-xl lg:border lg:border-line lg:shadow-[0_1px_2px_rgb(0_0_0/0.03)] flex flex-col">
          <header className="lg:hidden h-14 border-b border-line glass flex items-center gap-2 px-3 sticky top-0 z-30">
            <button onClick={() => setMobileOpen(true)} aria-label="Open menu"
              className="w-9 h-9 rounded-md flex items-center justify-center text-ink hover:bg-ink/[0.05]">
              <Menu size={19} />
            </button>
            <Link href="/" aria-label="Today" className="flex items-center">
              <LogoMark size={22} />
            </Link>
            <div className="flex-1" />
            {openAsk && (
              <button onClick={() => openAsk()} aria-label="Ask the assistant"
                className="w-9 h-9 rounded-md flex items-center justify-center text-ink hover:bg-ink/[0.05]">
                <MessageSquareText size={18} />
              </button>
            )}
            <button onClick={() => setPaletteOpen(true)} aria-label="Search"
              className="w-9 h-9 rounded-md flex items-center justify-center text-ink hover:bg-ink/[0.05]">
              <Search size={18} />
            </button>
            <NewMenu me={me} />
          </header>

          <main id="main-content" className="flex-1 w-full max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-7 lg:py-8">
            {me && rolesFor(pathname) && !rolesFor(pathname)!.includes(me.role) ? (
              <div className="flex flex-col items-center text-center py-24">
                <Lock size={22} strokeWidth={1.5} className="text-faint mb-3" aria-hidden />
                <p className="text-sm font-medium text-ink">This page isn&apos;t available for your role</p>
                <p className="text-sm text-muted mt-1 max-w-sm">
                  It&apos;s open to {rolesFor(pathname)!.map((r) => (r === "receptionist" ? "front desk" : `${r}s`)).join(" and ")}. Ask your clinic admin if you need access.
                </p>
                <Link href="/" className="mt-4 text-[13px] font-medium text-clinical hover:underline">Back to Today</Link>
              </div>
            ) : children}
          </main>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} me={me}
        onAsk={openAsk && ((q: string) => { setPaletteOpen(false); openAsk(q); })} />
      <Assistant open={askOpen} onClose={() => setAskOpen(false)} me={me} seed={askSeed}
        onSeedUsed={() => setAskSeed(null)} privateMode={ai?.private} />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

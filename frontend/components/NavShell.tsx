"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BellRing, Building2, CalendarCheck, CalendarDays, ChartColumn, ChevronDown, CircleHelp, FlaskConical,
  Hourglass, House, LogOut, Menu, Moon, Package, PenLine, PhoneCall, Plus, ReceiptIndianRupee, Search,
  Settings, Sun, UserCog, UserRound, Users, type LucideIcon,
} from "lucide-react";
import { clearToken, api } from "@/lib/api";
import { useTheme } from "@/components/ThemeProvider";
import { LogoMark } from "@/components/Logo";
import CommandPalette, { useCommandPalette } from "@/components/CommandPalette";
import ShortcutsHelp, { useShortcutsHelp } from "@/components/ShortcutsHelp";
import { AI_ENABLED } from "@/lib/config";
import { getClinic, onClinicChange, setClinic } from "@/lib/clinic";

// Reachable without signing in; rendered without the app chrome.
const PUBLIC_PATHS = new Set(["/login", "/forgot-password", "/reset-password"]);

type NavItem = { href: string; label: string; icon: LucideIcon; roles?: string[]; hidden?: boolean };

const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Today", icon: House }] },
  {
    label: "Daily",
    items: [
      { href: "/appointments", label: "Reservations", icon: CalendarDays },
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

function Sidebar({ pathname, me, onNavigate }: { pathname: string; me: any; onNavigate?: () => void }) {
  const clinic = useClinicProfile();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const { theme, toggle } = useTheme();

  return (
    <div className="flex flex-col h-full text-white/70">
      <Link href="/" onClick={onNavigate} className="flex items-center gap-3 px-5 h-16 shrink-0 border-b border-white/[0.06]">
        <LogoMark size={30} />
        <div className="min-w-0 leading-tight">
          <p className="font-display text-[15px] font-semibold text-white truncate">{clinic.clinic_name}</p>
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/40 truncate">Clinic OS</p>
        </div>
      </Link>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary">
        {NAV.map((group, gi) => {
          const items = group.items.filter((it) => !it.hidden && (!it.roles || (me && it.roles.includes(me.role))));
          if (items.length === 0) return null;
          return (
            <div key={gi}>
              {group.label && (
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/30 px-3 mb-1.5">{group.label}</p>
              )}
              <ul className="space-y-0.5">
                {items.map(({ href, label, icon: Icon }) => {
                  const active = isActive(pathname, href);
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={`group flex items-center gap-3 px-3 py-2 rounded-lg text-[13.5px] transition-colors ${
                          active ? "bg-white/[0.09] text-white font-medium" : "hover:bg-white/[0.05] hover:text-white"
                        }`}
                      >
                        <Icon size={17} strokeWidth={active ? 2 : 1.75} className={active ? "text-[#5FD0C2]" : "text-white/45 group-hover:text-white/80"} />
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

      {/* Signed-in user */}
      <div className="relative p-3 border-t border-white/[0.06]">
        <button
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          className="w-full flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-white/[0.05] text-left"
        >
          <span className="w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center text-sm font-semibold shrink-0">
            {me?.name ? me.name.charAt(0).toUpperCase() : "·"}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] text-white truncate">{me?.name || "…"}</span>
            <span className="block text-[11px] text-white/40 capitalize truncate">{me?.role || ""}</span>
          </span>
          <ChevronDown size={15} className={`text-white/40 transition-transform ${menuOpen ? "rotate-180" : ""}`} />
        </button>
        {menuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
            <div className="absolute bottom-full left-3 right-3 mb-2 z-50 rounded-xl border border-line bg-surface text-ink shadow-panel overflow-hidden animate-pop">
              <Link href="/account" onClick={() => { setMenuOpen(false); onNavigate?.(); }} className="flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-paper">
                <UserRound size={15} className="text-muted" /> My account &amp; password
              </Link>
              <button onClick={toggle} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-paper">
                {theme === "dark" ? <Sun size={15} className="text-muted" /> : <Moon size={15} className="text-muted" />}
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </button>
              <button
                onClick={() => { clearToken(); router.replace("/login"); }}
                className="w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-danger hover:bg-paper border-t border-line"
              >
                <LogOut size={15} /> Sign out
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function NewMenu({ me }: { me: any }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const canBill = me && ["admin", "receptionist"].includes(me.role);
  const items = [
    { href: "/appointments?new=1", label: "Appointment", hint: "Book a visit" },
    { href: "/patients?new=1", label: "Patient", hint: "Register someone new" },
    ...(canBill ? [{ href: "/billing?new=1", label: "Invoice", hint: "Bill and take payment" }] : []),
  ];
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="h-9 pl-3 pr-3.5 rounded-lg bg-primary text-white text-sm font-medium flex items-center gap-1.5 hover:bg-primaryDark transition-colors"
      >
        <Plus size={16} strokeWidth={2.25} /> <span className="hidden sm:inline">New</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-60 z-50 rounded-xl border border-line bg-surface shadow-panel overflow-hidden animate-pop py-1">
            {items.map((it) => (
              <Link key={it.href} href={it.href} onClick={() => setOpen(false)} className="block px-4 py-2.5 hover:bg-paper">
                <span className="block text-sm text-ink font-medium">{it.label}</span>
                <span className="block text-xs text-muted">{it.hint}</span>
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
    setMobileOpen(false);
  }, [pathname]);

  if (isPublic) return <>{children}</>;
  if (!ready) return null;
  // Full-screen, no navigation: the account must set its own password first.
  if (pathname === "/change-password") return <>{children}</>;

  return (
    <div className="min-h-screen bg-paper">
      <a href="#main-content" className="sr-only focusable">Skip to main content</a>

      <aside className="fixed inset-y-0 left-0 w-60 bg-brandDark hidden lg:block z-40" aria-label="Sidebar">
        <Sidebar pathname={pathname} me={me} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/50 backdrop-blur-sm animate-fade" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-brandDark animate-in" aria-label="Sidebar">
            <Sidebar pathname={pathname} me={me} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-60 flex flex-col min-h-screen">
        <header className="h-16 border-b border-line glass flex items-center gap-3 px-4 md:px-8 sticky top-0 z-30">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="lg:hidden w-9 h-9 rounded-lg border border-line flex items-center justify-center text-ink shrink-0"
          >
            <Menu size={18} />
          </button>

          <button
            onClick={() => setPaletteOpen(true)}
            className="flex-1 max-w-md flex items-center gap-2.5 border border-line rounded-lg px-3.5 h-9 text-sm bg-surface text-muted hover:border-clinical/40 transition-colors"
          >
            <Search size={15} />
            <span className="flex-1 text-left truncate">Search patients or jump to…</span>
            <kbd className="hidden sm:inline font-mono text-[10px] border border-line rounded px-1.5 py-0.5">Ctrl K</kbd>
          </button>

          <div className="flex-1" />
          <button
            onClick={() => setHelpOpen(true)}
            title="Keyboard shortcuts (press ?)"
            aria-label="Keyboard shortcuts"
            className="w-9 h-9 rounded-lg hidden sm:flex items-center justify-center text-muted hover:text-ink hover:bg-surface transition-colors"
          >
            <CircleHelp size={18} strokeWidth={1.75} />
          </button>
          <NewMenu me={me} />
        </header>

        <main id="main-content" className="flex-1 px-4 md:px-8 xl:px-10 py-6 md:py-8 w-full max-w-[1320px] mx-auto">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} me={me} />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

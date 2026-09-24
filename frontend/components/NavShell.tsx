"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearToken, api } from "@/lib/api";
import { useTheme } from "@/components/ThemeProvider";
import { Logo } from "@/components/Logo";
import CommandPalette, { useCommandPalette } from "@/components/CommandPalette";
import ShortcutsHelp, { useShortcutsHelp } from "@/components/ShortcutsHelp";
import { AI_ENABLED, INTEGRATIONS_ENABLED } from "@/lib/config";

// Reachable without signing in; rendered without the app chrome.
const PUBLIC_PATHS = new Set(["/login", "/forgot-password", "/reset-password"]);

// Pages hidden when their backing service isn't available.
// Scribble is deliberately NOT here: it falls back to on-device recognition,
// so it works with or without an AI key.
const HIDDEN_HREFS = new Set<string>([
  ...(!AI_ENABLED ? ["/voice-calls"] : []),
  ...(!INTEGRATIONS_ENABLED ? ["/recalls"] : []),
]);

const NAV_GROUPS = [
  {
    label: "CLINIC",
    items: [
      { href: "/scribble", label: "✎ Scribble (Diary)" },
      { href: "/appointments", label: "Reservations" },
      { href: "/patients", label: "Patients" },
      { href: "/lab", label: "Treatments" },
      { href: "/staff", label: "Staff List", adminOnly: true },
    ],
  },
  {
    label: "FINANCE",
    items: [
      { href: "/billing", label: "Billing" },
      { href: "/purchases", label: "Purchases" },
    ],
  },
  {
    label: "PHYSICAL ASSET",
    items: [{ href: "/stocks", label: "Stocks" }],
  },
  {
    label: "OPERATIONS",
    items: [
      { href: "/waitlist", label: "Waitlist" },
      { href: "/crm", label: "Recall & Referrals" },
      { href: "/recalls", label: "Recall Due" },
      { href: "/hr", label: "Staff HR" },
    ],
  },
  {
    label: "AI RECEPTIONIST",
    items: [{ href: "/voice-calls", label: "Voice Calls" }],
  },
  {
    label: "ADMIN",
    items: [{ href: "/branches", label: "Branches" }],
  },
];

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <button
      onClick={toggle}
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      aria-label="Toggle theme"
      className="w-9 h-9 rounded-full border border-line flex items-center justify-center text-muted hover:text-ink hover:bg-paper transition-colors"
    >
      {theme === "dark" ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </button>
  );
}

function SidebarContent({
  pathname,
  branches,
  me,
  onNavigate,
}: {
  pathname: string;
  branches: any[];
  me: any;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  return (
    <>
      <div className="px-6 py-6 border-b border-brandDarkLine">
        {/* Clicking the brand goes home, as people expect from a logo. */}
        <Link href="/" onClick={onNavigate} aria-label="CR Dental Care — go to dashboard" className="block hover:opacity-90 transition-opacity">
          <Logo size={30} subtitle="Chennai · CRDC" />
        </Link>
      </div>

      <div className="px-4 py-3 border-b border-brandDarkLine">
        <Link
          href="/branches"
          onClick={onNavigate}
          className="block border border-brandDarkLine rounded-lg px-3 py-2 bg-white/5 hover:bg-white/10 transition-colors"
        >
          <p className="text-sm font-medium text-white truncate">
            {branches.length > 0 ? branches[0].name : "No branch set up"}
          </p>
          <p className="text-xs text-white/50 truncate">
            {branches.length > 1 ? `+${branches.length - 1} more branch(es)` : "Multi-branch ready"}
          </p>
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
        <Link
          href="/"
          onClick={onNavigate}
          aria-current={pathname === "/" ? "page" : undefined}
          className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors border-l-2 ${
            pathname === "/"
              ? "border-accent bg-white/10 text-white font-medium"
              : "border-transparent text-white/60 hover:bg-white/5 hover:text-white"
          }`}
        >
          Dashboard
        </Link>

        <Link
          href="/features"
          onClick={onNavigate}
          aria-current={pathname === "/features" ? "page" : undefined}
          className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors border-l-2 ${
            pathname === "/features"
              ? "border-accent bg-white/10 text-white font-medium"
              : "border-transparent text-white/60 hover:bg-white/5 hover:text-white"
          }`}
        >
          ✦ Feature Catalog
        </Link>

        {NAV_GROUPS.map((group) => {
          const items = group.items.filter(
            (it) => !HIDDEN_HREFS.has(it.href) && (!it.adminOnly || me?.role === "admin")
          );
          if (items.length === 0) return null;
          return (
          <div key={group.label}>
            <p className="text-[10px] uppercase tracking-wider text-white/35 px-3 mb-1.5">{group.label}</p>
            <div className="flex flex-col gap-0.5">
              {items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + "/");
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`px-3 py-2 rounded-md text-sm transition-colors border-l-2 ${
                      active
                        ? "border-accent bg-white/10 text-white font-medium"
                        : "border-transparent text-white/60 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-brandDarkLine">
        <Link
          href="/settings"
          onClick={onNavigate}
          className={`block px-3 py-2 rounded-md text-sm mb-2 border-l-2 ${
            pathname === "/settings"
              ? "border-accent bg-white/10 text-white font-medium"
              : "border-transparent text-white/60 hover:bg-white/5 hover:text-white"
          }`}
        >
          ⚙ Settings
        </Link>
        <button
          onClick={() => {
            clearToken();
            router.replace("/login");
          }}
          className="text-sm text-white/50 hover:text-white transition-colors px-3"
        >
          Sign out
        </button>
        <div className="mt-3 px-3 pt-3 border-t border-brandDarkLine">
          <p className="text-[11px] text-white/60 font-medium">Dr. C. Vijai Krishnan, MDS</p>
          <p className="text-[10px] text-white/35 leading-relaxed">
            Oral &amp; Maxillofacial Prosthodontist &amp; Implantologist
          </p>
          <a href="tel:+919841630787" className="text-[10px] text-white/45 hover:text-white transition-colors">
            📞 98416 30787
          </a>
        </div>
      </div>
    </>
  );
}

export default function NavShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const { open: paletteOpen, setOpen: setPaletteOpen } = useCommandPalette();
  const { open: helpOpen, setOpen: setHelpOpen } = useShortcutsHelp();

  // "g then <key>" quick navigation (skips when typing in a field).
  useEffect(() => {
    let lastG = 0;
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const now = Date.now();
      if (e.key.toLowerCase() === "g") {
        lastG = now;
        return;
      }
      if (now - lastG < 1200) {
        const dest: Record<string, string> = { d: "/", p: "/patients", a: "/appointments", f: "/features" };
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
    // browser back to /login on its own.
    api.me()
      .then((user) => {
        setMe(user);
        if (user?.must_change_password && pathname !== "/change-password") {
          router.replace("/change-password");
        }
      })
      .catch(() => {});
    api.listBranches().then(setBranches).catch(() => {});
    // Re-validating on every navigation is deliberate: it catches a session
    // revoked in another tab without waiting for the next failed request.
  }, [pathname, router, isPublic]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (isPublic) return <>{children}</>;
  if (!ready) return null;
  // Full-screen, no navigation: the account must set its own password first.
  if (pathname === "/change-password") return <>{children}</>;

  return (
    <div className="min-h-screen flex bg-paper">
      <a href="#main-content" className="sr-only focusable">Skip to main content</a>
      {/* Desktop sidebar — only on large screens; tablets use the drawer so the
          page isn't squeezed by a fixed 16rem rail. */}
      <aside className="w-64 shrink-0 bg-brandDark flex-col hidden lg:flex" aria-label="Primary navigation">
        <SidebarContent pathname={pathname} branches={branches} me={me} />
      </aside>

      {/* Mobile/tablet drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/50 backdrop-blur-sm animate-fade" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-brandDark flex flex-col animate-in">
            <SidebarContent pathname={pathname} branches={branches} me={me} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-line glass flex items-center justify-between px-4 md:px-6 gap-3 md:gap-4 shadow-sm sticky top-0 z-30">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="lg:hidden w-9 h-9 rounded-lg border border-line flex items-center justify-center text-ink shrink-0"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
          </button>

          <button
            onClick={() => setPaletteOpen(true)}
            className="flex-1 max-w-md flex items-center gap-2 border border-line rounded-lg px-4 py-2 text-sm bg-paper text-muted hover:border-primary/40 transition-colors"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
            <span className="flex-1 text-left truncate">Search patients, pages…</span>
            <kbd className="hidden sm:inline text-[10px] border border-line rounded px-1.5 py-0.5">⌘K</kbd>
          </button>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setHelpOpen(true)}
              title="Keyboard shortcuts (press ?)"
              aria-label="Keyboard shortcuts"
              className="w-9 h-9 rounded-full border border-line hidden sm:flex items-center justify-center text-muted hover:text-ink hover:bg-paper transition-colors"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></svg>
            </button>
            <ThemeToggle />
            {me && (
              <div className="text-right hidden sm:block">
                <p className="text-sm font-medium text-ink">{me.name}</p>
                <p className="text-xs text-muted capitalize">{me.role}</p>
              </div>
            )}
            <div className="relative">
              <button
                onClick={() => setAccountOpen((o) => !o)}
                aria-label="Account menu"
                aria-expanded={accountOpen}
                className="w-9 h-9 rounded-full bg-primary flex items-center justify-center text-white font-semibold text-sm shadow-card shrink-0 hover:bg-primaryDark transition-colors"
              >
                {me?.name ? me.name.charAt(0).toUpperCase() : "?"}
              </button>
              {accountOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setAccountOpen(false)} />
                  <div className="absolute right-0 mt-2 w-56 z-50 rounded-xl border border-line bg-surface shadow-panel overflow-hidden animate-pop">
                    <div className="px-4 py-3 border-b border-line">
                      <p className="text-sm font-medium text-ink truncate">{me?.name || "Signed in"}</p>
                      <p className="text-xs text-muted truncate">{me?.email || ""}</p>
                      {me?.role && <p className="text-xs text-clinical capitalize mt-0.5">{me.role}</p>}
                    </div>
                    <Link href="/account" onClick={() => setAccountOpen(false)} className="block px-4 py-2.5 text-sm text-ink hover:bg-paper">
                      My account &amp; password
                    </Link>
                    <Link href="/settings" onClick={() => setAccountOpen(false)} className="block px-4 py-2.5 text-sm text-ink hover:bg-paper">
                      ⚙ Settings
                    </Link>
                    <button
                      onClick={() => { clearToken(); router.replace("/login"); }}
                      className="w-full text-left px-4 py-2.5 text-sm text-danger hover:bg-paper"
                    >
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-4 md:px-10 py-6 md:py-8 max-w-6xl mx-auto w-full">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} me={me} />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

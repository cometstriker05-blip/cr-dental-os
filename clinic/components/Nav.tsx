"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { CalendarDays, ClipboardList, FlaskConical, Inbox, LogOut, Menu, MessageCircle, Receipt, Settings, Stethoscope, Users } from "lucide-react";
import { LogoMark } from "./Logo";
import { cx } from "./ui";

const ICONS = { today: CalendarDays, requests: Inbox, queue: Stethoscope, patients: Users, billing: Receipt, lab: FlaskConical, messages: MessageCircle, settings: Settings, notes: ClipboardList };

export type NavItem = { key: keyof typeof ICONS; href: string; label: string; count?: number; urgent?: boolean };

export function Nav({ items, clinic, user, role }: { items: NavItem[]; clinic: string; user: string; role: string }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const active = (href: string) => path === href || path.startsWith(href + "/");

  return (
    <>
      {/* Sidebar: tablet landscape and up */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-[232px] flex-col border-r border-line bg-bg px-3 py-4 z-20">
        <div className="flex items-center gap-2.5 px-2 pb-5">
          <LogoMark />
          <div className="min-w-0">
            <p className="text-[14px] font-semibold leading-tight truncate">{clinic}</p>
            <p className="text-xs text-muted leading-tight">Dental OS</p>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Main">
          {items.map((it) => {
            const Icon = ICONS[it.key];
            const on = active(it.href);
            return (
              <Link key={it.href} href={it.href} aria-current={on ? "page" : undefined}
                className={cx("group flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[14px] transition-colors",
                  on ? "bg-surface text-ink font-medium shadow-card" : "text-ink-2 hover:bg-sunken")}>
                <Icon size={17} strokeWidth={on ? 2.1 : 1.8} className={on ? "text-brand" : "text-muted group-hover:text-ink-2"} />
                <span className="flex-1">{it.label}</span>
                {!!it.count && (
                  <span className={cx("min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold grid place-items-center tnum",
                    it.urgent ? "bg-amber text-white" : "bg-sunken text-ink-2 group-aria-[current=page]:bg-brand-soft")}>{it.count}</span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-line pt-3 px-2 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium truncate">{user}</p>
            <p className="text-xs text-muted capitalize">{role}</p>
          </div>
          <form action="/login/out" method="post">
            <button className="h-8 w-8 grid place-items-center rounded-lg text-muted hover:text-ink hover:bg-sunken" title="Sign out" aria-label="Sign out"><LogOut size={16} /></button>
          </form>
        </div>
      </aside>

      {/* Top bar + bottom tabs: phones and portrait tablets */}
      <header className="lg:hidden sticky top-0 z-20 bg-bg/90 backdrop-blur border-b border-line flex items-center gap-2.5 h-14 px-4">
        <LogoMark size={26} />
        <p className="font-semibold text-[15px] flex-1 truncate">{clinic}</p>
        <form action="/login/out" method="post">
          <button className="h-9 w-9 grid place-items-center rounded-lg text-muted hover:bg-sunken" aria-label="Sign out"><LogOut size={17} /></button>
        </form>
      </header>
      {more && (
        <div className="lg:hidden fixed inset-0 z-20 bg-ink/20" onClick={() => setMore(false)}>
          <div className="pop absolute right-3 bottom-[calc(68px+env(safe-area-inset-bottom))] w-56 bg-surface rounded-2xl shadow-pop p-1.5" onClick={(e) => e.stopPropagation()}>
            {items.slice(4).map((it) => {
              const Icon = ICONS[it.key];
              return (
                <Link key={it.href} href={it.href} onClick={() => setMore(false)} className={cx("flex items-center gap-3 h-11 px-3 rounded-xl text-[14.5px]", active(it.href) ? "bg-brand-soft text-brand-ink font-medium" : "hover:bg-sunken")}>
                  <Icon size={18} className="text-muted" />{it.label}
                  {!!it.count && <span className="ml-auto text-xs font-semibold text-muted tnum">{it.count}</span>}
                </Link>
              );
            })}
          </div>
        </div>
      )}
      <nav aria-label="Main" className="lg:hidden fixed bottom-0 inset-x-0 z-20 bg-surface/95 backdrop-blur border-t border-line flex pb-[env(safe-area-inset-bottom)]">
        {(items.length > 5 ? items.slice(0, 4) : items).map((it) => {
          const Icon = ICONS[it.key];
          const on = active(it.href);
          return (
            <Link key={it.href} href={it.href} aria-current={on ? "page" : undefined}
              className={cx("flex-1 flex flex-col items-center justify-center gap-0.5 h-[60px] text-[11px] relative", on ? "text-brand font-medium" : "text-muted")}>
              <Icon size={21} strokeWidth={on ? 2.1 : 1.8} />
              {it.label}
              {!!it.count && <span className={cx("absolute top-1.5 left-1/2 ml-2 min-w-4 h-4 px-1 rounded-full text-[10px] font-semibold grid place-items-center text-white", it.urgent ? "bg-amber" : "bg-ink-2")}>{it.count}</span>}
            </Link>
          );
        })}
        {items.length > 5 && (
          <button onClick={() => setMore((m) => !m)} aria-expanded={more}
            className={cx("flex-1 flex flex-col items-center justify-center gap-0.5 h-[60px] text-[11px]", more || items.slice(4).some((it) => active(it.href)) ? "text-brand font-medium" : "text-muted")}>
            <Menu size={21} strokeWidth={1.8} />More
          </button>
        )}
      </nav>
    </>
  );
}

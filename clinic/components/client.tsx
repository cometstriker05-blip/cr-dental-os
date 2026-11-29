"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { cx } from "./ui";

/* ---------- Toasts ---------- */
type Toast = { id: number; text: string; tone: "ok" | "error" };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, text, tone }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed z-50 left-1/2 -translate-x-1/2 bottom-[calc(84px+env(safe-area-inset-bottom))] lg:bottom-6 flex flex-col gap-2 items-center pointer-events-none" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={cx("pop pointer-events-auto rounded-xl px-4 py-2.5 text-[13.5px] font-medium shadow-pop",
            t.tone === "ok" ? "bg-ink text-white" : "bg-red text-white")}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Runs a server action, shows its message, refreshes the page data. */
export function useAction() {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = useCallback(<T extends { ok: boolean; msg?: string; error?: string }>(fn: () => Promise<T>, after?: (r: T) => void) => {
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) { toast(r.error || "Something went wrong", "error"); return; }
        if (r.msg) toast(r.msg);
        after?.(r);
        router.refresh();
      } catch (e: any) {
        toast(e?.message || "Something went wrong", "error");
      }
    });
  }, [router, toast]);
  return { run, pending };
}

/* ---------- Dialog ---------- */
export function Dialog({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setTimeout(() => ref.current?.querySelector<HTMLElement>("input,select,textarea,button:not([data-close])")?.focus(), 30);
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-ink/30 backdrop-blur-[2px] sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal aria-label={title}
        className={cx("pop bg-surface w-full rounded-t-2xl sm:rounded-2xl shadow-pop flex flex-col max-h-[92dvh]", wide ? "sm:max-w-[680px]" : "sm:max-w-[480px]")}>
        <div className="flex items-center justify-between gap-3 px-5 h-14 border-b border-line shrink-0">
          <h2 className="text-[16px] font-semibold">{title}</h2>
          <button data-close onClick={onClose} aria-label="Close" className="h-8 w-8 -mr-1.5 grid place-items-center rounded-lg text-muted hover:bg-sunken"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-3.5 border-t border-line flex justify-end gap-2 shrink-0 pb-[max(14px,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ---------- Segmented choice ---------- */
export function Choice<T extends string>({ value, options, onChange, size = "md" }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; size?: "sm" | "md" }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cx("rounded-lg border font-medium transition-colors", size === "sm" ? "h-8 px-2.5 text-[13px]" : "h-9 px-3 text-[13.5px]",
            value === o.value ? "bg-brand text-white border-brand" : "bg-surface border-line-strong text-ink-2 hover:bg-sunken")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

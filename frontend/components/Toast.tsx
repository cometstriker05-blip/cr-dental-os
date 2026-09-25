"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

type ToastKind = "success" | "error" | "info";
type Toast = { id: number; message: string; kind: ToastKind };

const ToastContext = createContext<{
  toast: (message: string, kind?: ToastKind) => void;
}>({ toast: () => {} });

let counter = 0;

const KIND_STYLES: Record<ToastKind, string> = {
  success: "text-success",
  error: "text-danger",
  info: "text-clinical",
};

const ICONS: Record<ToastKind, string> = {
  success: "✓",
  error: "✕",
  info: "i",
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((message: string, kind: ToastKind = "info") => {
    const id = ++counter;
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-[100] flex flex-col items-end gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === "error" ? "alert" : "status"}
            className={`animate-pop pointer-events-auto flex items-start gap-2.5 max-w-sm rounded-lg border border-line bg-surface px-3.5 py-2.5 shadow-panel ${KIND_STYLES[t.kind]}`}
          >
            <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center text-[13px] font-semibold" aria-hidden>
              {ICONS[t.kind]}
            </span>
            <p className="text-sm text-ink leading-snug">{t.message}</p>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

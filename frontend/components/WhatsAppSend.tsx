"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { Copy, ExternalLink, X } from "lucide-react";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";

/**
 * One-tap WhatsApp. While the clinic's number isn't connected to Meta, every
 * message the app prepares opens here: a preview, then "Open WhatsApp", which
 * opens the chat on whatever WhatsApp is signed in on this device with the
 * message filled in. The desk presses Send there.
 */
type Msg = { id?: string; status?: string; error?: string | null; manual_url?: string | null; manual_text?: string | null; phone?: string | null };
type Ctx = { deliver: (m: Msg | null | undefined, done?: string) => void; open: (m: Msg) => void };

const WaCtx = createContext<Ctx>({ deliver: () => {}, open: () => {} });
export const useWhatsApp = () => useContext(WaCtx);

export function WhatsAppIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21c5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2Zm0 18.15a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 4.54 0 8.24 3.7 8.24 8.24s-3.7 8.24-8.25 8.24Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.16.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.5.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.35-.77-1.85-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.22-.16-.47-.29Z" />
    </svg>
  );
}

function prettyPhone(p?: string | null) {
  if (!p) return "";
  const d = p.replace(/\D/g, "");
  return d.length === 12 && d.startsWith("91") ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`;
}

export function WhatsAppSendProvider({ children }: { children: React.ReactNode }) {
  const { toast } = useToast();
  const [msg, setMsg] = useState<Msg | null>(null);

  const open = useCallback((m: Msg) => setMsg(m), []);
  const deliver = useCallback((m: Msg | null | undefined, done?: string) => {
    if (m?.manual_url) { setMsg(m); return; }
    if (m?.status === "failed") { toast(`WhatsApp didn't go: ${m.error}`, "error"); return; }
    if (done) toast(done, "success");
  }, [toast]);

  function send() {
    if (!msg?.manual_url) return;
    window.open(msg.manual_url, "_blank", "noopener");
    if (msg.id) api.markWhatsappOpened(msg.id).catch(() => {});
    window.dispatchEvent(new Event("dos:changed"));
    setMsg(null);
  }

  return (
    <WaCtx.Provider value={{ deliver, open }}>
      {children}
      {msg && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center" role="dialog" aria-modal aria-label="Send on WhatsApp">
          <div className="absolute inset-0 bg-black/40 animate-fade" onClick={() => setMsg(null)} />
          <div className="relative w-full sm:w-[420px] bg-surface rounded-t-2xl sm:rounded-2xl shadow-panel overflow-hidden animate-pop">
            <div className="flex items-center gap-3 px-4 py-3 bg-[#008069] text-white">
              <span className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center"><WhatsAppIcon size={20} /></span>
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-medium">Send on WhatsApp</p>
                <p className="text-xs text-white/80 tabular-nums">To {prettyPhone(msg.phone)}</p>
              </div>
              <button onClick={() => setMsg(null)} aria-label="Close" className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center"><X size={17} /></button>
            </div>
            <div className="px-4 py-5 bg-[#efeae2] dark:bg-[#0b141a] max-h-[50vh] overflow-y-auto">
              <div className="ml-auto max-w-[88%] rounded-lg rounded-tr-none bg-[#d9fdd3] dark:bg-[#005c4b] text-[#111b21] dark:text-[#e9edef] px-3 py-2 text-[14px] leading-snug whitespace-pre-wrap break-words shadow-sm">
                {msg.manual_text}
              </div>
            </div>
            <div className="p-4 space-y-2">
              <button onClick={send} className="w-full h-12 rounded-xl bg-[#25d366] hover:bg-[#1fbe5b] text-[#0b141a] font-semibold inline-flex items-center justify-center gap-2">
                <WhatsAppIcon size={20} /> Open WhatsApp and send
              </button>
              <div className="flex gap-2">
                <button onClick={() => { navigator.clipboard?.writeText(msg.manual_text || ""); toast("Message copied", "success"); }}
                  className="flex-1 h-10 rounded-lg border border-line text-sm text-ink/80 hover:bg-ink/[0.04] inline-flex items-center justify-center gap-1.5"><Copy size={15} /> Copy text</button>
                <button onClick={() => setMsg(null)} className="flex-1 h-10 rounded-lg border border-line text-sm text-ink/80 hover:bg-ink/[0.04] inline-flex items-center justify-center gap-1.5"><ExternalLink size={15} /> Send later</button>
              </div>
              <p className="text-xs text-muted text-center pt-1">Opens WhatsApp on this device with the message ready. Press Send there.</p>
            </div>
          </div>
        </div>
      )}
    </WaCtx.Provider>
  );
}

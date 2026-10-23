"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, Check, Circle, CircleDot, Mic, RotateCcw, Square, X } from "lucide-react";
import { api, type AiCard, type AiPlanStep } from "@/lib/api";
import { startRecording, voiceSupported, type Recording } from "@/lib/voice";

type Item =
  | { kind: "user"; text: string; voiceSeconds?: number }
  | { kind: "assistant"; text: string; choices: string[]; steps: string[]; cards: AiCard[]; plan: AiPlanStep[] | null }
  | { kind: "error"; text: string };

const SUGGESTIONS: Record<string, string[]> = {
  receptionist: [
    "Who's booked for tomorrow?",
    "Show unpaid bills over ₹2,000",
    "Email reminders to tomorrow's patients",
    "Which lab work is ready to fit?",
  ],
  doctor: [
    "What's on my schedule today?",
    "Summarise this patient",
    "Who is due for a check-up?",
    "Which lab cases are overdue?",
  ],
  admin: [
    "How did we do this month?",
    "What needs attention today?",
    "Who owes us the most?",
    "Which stock is running low?",
  ],
};

// The assistant ends a question with "Choices: a | b | c"; those become buttons.
function splitChoices(text: string): { text: string; choices: string[] } {
  const lines = text.trimEnd().split("\n");
  const last = lines[lines.length - 1] || "";
  const m = last.match(/^\s*choices?\s*:\s*(.+)$/i);
  if (!m) return { text, choices: [] };
  const choices = m[1].split("|").map((c) => c.trim()).filter(Boolean).slice(0, 6);
  return { text: lines.slice(0, -1).join("\n").trimEnd(), choices };
}

function Reply({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1 text-[14px] leading-relaxed text-ink">
      {lines.map((line, i) => {
        const bullet = /^\s*[-•*]\s+/.test(line);
        const clean = line.replace(/^\s*[-•*]\s+/, "");
        const parts = clean.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
          p.startsWith("**") && p.endsWith("**") ? <strong key={j} className="font-semibold">{p.slice(2, -2)}</strong> : <span key={j}>{p}</span>);
        if (!line.trim()) return <div key={i} className="h-1" />;
        return bullet ? (
          <div key={i} className="flex gap-2"><span className="text-faint select-none">·</span><span>{parts}</span></div>
        ) : <p key={i}>{parts}</p>;
      })}
    </div>
  );
}

function Plan({ plan }: { plan: AiPlanStep[] }) {
  return (
    <ol className="border border-line rounded-lg px-3.5 py-2.5 space-y-1.5">
      {plan.map((s, i) => (
        <li key={i} className="flex items-start gap-2 text-[13px]">
          {s.status === "done" ? <Check size={14} className="mt-0.5 text-success shrink-0" />
            : s.status === "doing" ? <CircleDot size={14} className="mt-0.5 text-clinical shrink-0" />
              : <Circle size={14} className="mt-0.5 text-faint shrink-0" />}
          <span className={s.status === "done" ? "text-muted line-through" : "text-ink"}>{s.step}</span>
        </li>
      ))}
    </ol>
  );
}

function ActionCard({ card, onConfirm, onCancel }: { card: AiCard; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="border border-line rounded-lg bg-surface overflow-hidden">
      <div className="px-3.5 pt-3 pb-2.5">
        <p className="text-[13px] font-semibold text-ink">{card.title}</p>
        {card.after && card.after.length > 0 && card.status === "pending" && (
          <p className="text-xs text-muted mt-0.5">Also does first: {card.after.join(", ")}</p>
        )}
        <dl className="mt-2 grid grid-cols-[minmax(76px,auto)_1fr] gap-x-3 gap-y-1 text-[13px]">
          {card.lines.map(([label, value], i) => (
            <div key={i} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="text-ink tabular-nums break-words whitespace-pre-line">{value}</dd>
            </div>
          ))}
        </dl>
        {card.warnings?.map((w, i) => <p key={i} className="mt-2 text-xs text-warning">{w}</p>)}
      </div>
      <div className="px-3.5 py-2 border-t border-line bg-paper/50 flex items-center gap-2 min-h-[42px]">
        {card.status === "pending" && (
          <>
            <button onClick={onConfirm} className="h-7 px-3 rounded-md bg-primary text-onPrimary text-[13px] font-medium hover:bg-primaryDark">Confirm</button>
            <button onClick={onCancel} className="h-7 px-2.5 rounded-md text-[13px] text-muted hover:text-ink hover:bg-ink/[0.05]">Cancel</button>
          </>
        )}
        {card.status === "working" && <span className="text-[13px] text-muted">Working…</span>}
        {card.status === "done" && (
          <span className="flex items-center gap-1.5 text-[13px] text-success">
            <Check size={14} /> {card.message}
            {card.link && <Link href={card.link} className="ml-1 text-clinical hover:underline">Open</Link>}
          </span>
        )}
        {["failed", "expired", "missing"].includes(card.status) && <span className="text-[13px] text-danger">{card.message}</span>}
        {card.status === "cancelled" && <span className="text-[13px] text-muted">{card.message || "Cancelled. Nothing was changed."}</span>}
      </div>
    </div>
  );
}

export default function Assistant({ open, onClose, me, seed, onSeedUsed, privateMode }: {
  open: boolean; onClose: () => void; me: any; seed?: string | null; onSeedUsed?: () => void; privateMode?: boolean;
}) {
  const pathname = usePathname();
  const [items, setItems] = useState<Item[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [seconds, setSeconds] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const conversationRef = useRef<string | null>(null);
  // Card outcomes since the last message, so the assistant knows what was confirmed or cancelled.
  const eventsRef = useRef<string[]>([]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [items, busy]);

  useEffect(() => {
    if (open && seed) {
      send(seed);
      onSeedUsed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seed]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && open && !recording) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, recording, onClose]);

  function newConversation() {
    setItems([]);
    conversationRef.current = null;
    eventsRef.current = [];
  }

  async function send(text: string, audio?: { base64: string; seconds: number }) {
    if (busy || (!text.trim() && !audio)) return;
    const events = eventsRef.current;
    eventsRef.current = [];
    setItems((cur) => [...cur, { kind: "user", text: text.trim(), voiceSeconds: audio ? Math.round(audio.seconds) : undefined }]);
    setInput("");
    setBusy(true);
    try {
      const res = await api.aiChat({
        text: text.trim(), audio: audio?.base64, audio_mime: audio ? "audio/wav" : undefined, page: pathname,
        conversation_id: conversationRef.current, events,
      });
      conversationRef.current = res.conversation_id;
      const { text: reply, choices } = splitChoices(res.reply || "");
      setItems((cur) => [...cur, { kind: "assistant", text: reply, choices, steps: res.steps || [], cards: res.actions || [], plan: res.plan }]);
    } catch (e: any) {
      eventsRef.current = [...events, ...eventsRef.current];
      setItems((cur) => [...cur, { kind: "error", text: e.message || "Something went wrong. Try again." }]);
    } finally {
      setBusy(false);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }

  function updateCard(id: string, patch: Partial<AiCard>) {
    setItems((cur) => cur.map((it) => it.kind === "assistant"
      ? { ...it, cards: it.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) } : it));
  }

  function cardTitle(id: string) {
    for (const it of items) if (it.kind === "assistant") for (const c of it.cards) if (c.id === id) return c.title;
    return "Card";
  }

  async function confirm(card: AiCard) {
    updateCard(card.id, { status: "working" });
    try {
      const res = await api.aiConfirm(card.id);
      for (const dep of res.also || []) {
        updateCard(dep.id, { status: dep.status as AiCard["status"], message: dep.message, link: dep.link });
        eventsRef.current.push(`${cardTitle(dep.id)}: ${dep.message}`);
      }
      updateCard(card.id, { status: res.status as AiCard["status"], message: res.message, link: res.link });
      eventsRef.current.push(`${card.title}: ${res.message}`);
      if (res.status === "done") window.dispatchEvent(new CustomEvent("dos:changed"));
    } catch (e: any) {
      updateCard(card.id, { status: "failed", message: e.message });
    }
  }

  async function confirmAll(cards: AiCard[]) {
    for (const c of cards) {
      // A card may already have run as the first step of a later one.
      const current = (document.querySelector(`[data-card="${c.id}"]`) as HTMLElement | null)?.dataset.status;
      if (current && current !== "pending") continue;
      await confirm(c);
    }
  }

  async function cancel(card: AiCard) {
    updateCard(card.id, { status: "cancelled" });
    eventsRef.current.push(`${card.title}: cancelled by the person`);
    api.aiCancel(card.id).catch(() => {});
  }

  async function toggleMic() {
    if (recording) {
      const rec = recording;
      setRecording(null);
      const audio = await rec.stop();
      if (audio.seconds < 0.6) return;
      send("", audio);
      return;
    }
    try {
      setSeconds(0);
      let rec: Recording | null = null;
      rec = await startRecording(60, (s) => setSeconds(s), () => {
        setRecording(null);
        rec?.stop().then((audio) => send("", audio));
      });
      setRecording(rec);
    } catch {
      setItems((cur) => [...cur, { kind: "error", text: "The microphone isn't available. Allow microphone access for this site and try again." }]);
    }
  }

  function cancelRecording() {
    recording?.cancel();
    setRecording(null);
  }

  if (!open) return null;
  const suggestions = SUGGESTIONS[me?.role] || SUGGESTIONS.receptionist;
  const lastIndex = items.length - 1;

  return (
    <div className="fixed z-50 inset-0 lg:inset-auto lg:top-2 lg:bottom-2 lg:right-2 lg:w-[420px] bg-surface lg:rounded-xl border border-line shadow-panel flex flex-col animate-in"
      role="dialog" aria-label="Assistant">
      <div className="h-14 shrink-0 flex items-center gap-2 px-4 border-b border-line">
        <div className="flex-1 min-w-0">
          <h2 className="text-[15px] font-semibold text-ink leading-tight">Assistant</h2>
          <p className="text-xs text-muted leading-tight">{privateMode ? "Private. Changes wait for your confirmation." : "Changes wait for your confirmation."}</p>
        </div>
        {items.length > 0 && (
          <button onClick={newConversation} title="New conversation" aria-label="New conversation"
            className="w-8 h-8 rounded-md flex items-center justify-center text-muted hover:text-ink hover:bg-ink/[0.05]">
            <RotateCcw size={16} />
          </button>
        )}
        <button onClick={onClose} aria-label="Close assistant" className="w-8 h-8 rounded-md flex items-center justify-center text-muted hover:text-ink hover:bg-ink/[0.05]">
          <X size={18} />
        </button>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {items.length === 0 && (
          <div className="pt-2">
            <p className="text-[14px] text-ink">Ask about patients, the schedule, bills or stock, or give it a whole job to do.</p>
            <p className="text-[13px] text-muted mt-1">English, Tamil or a mix. Type, or press the microphone and speak. It asks if it needs something, and anything that changes a record shows a card first; nothing happens until you confirm it.</p>
            <div className="mt-4 flex flex-col gap-1.5">
              {suggestions.map((s) => (
                <button key={s} onClick={() => send(s)}
                  className="text-left text-[13.5px] text-ink px-3 py-2 rounded-md border border-line hover:border-lineStrong hover:bg-paper/60">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {items.map((it, i) => {
          if (it.kind === "user") {
            return (
              <div key={i} className="flex justify-end">
                <div className="max-w-[85%] rounded-lg bg-ink/[0.06] px-3 py-2 text-[14px] text-ink whitespace-pre-wrap">
                  {it.voiceSeconds !== undefined ? <span className="flex items-center gap-1.5 text-muted"><Mic size={13} /> Voice request, {it.voiceSeconds}s</span> : it.text}
                </div>
              </div>
            );
          }
          if (it.kind === "error") return <p key={i} className="text-[13px] text-danger">{it.text}</p>;
          const pending = it.cards.filter((c) => c.status === "pending");
          return (
            <div key={i} className="space-y-2.5">
              {it.steps.length > 0 && (
                <ul className="space-y-0.5">
                  {it.steps.map((s, j) => <li key={j} className="text-xs text-faint">{s}</li>)}
                </ul>
              )}
              {it.plan && it.plan.length > 0 && <Plan plan={it.plan} />}
              {it.text && <Reply text={it.text} />}
              {it.cards.map((c) => (
                <div key={c.id} data-card={c.id} data-status={c.status}>
                  <ActionCard card={c} onConfirm={() => confirm(c)} onCancel={() => cancel(c)} />
                </div>
              ))}
              {pending.length > 1 && (
                <button onClick={() => confirmAll(pending)}
                  className="h-8 px-3 rounded-md bg-primary text-onPrimary text-[13px] font-medium hover:bg-primaryDark">
                  Confirm all ({pending.length})
                </button>
              )}
              {i === lastIndex && it.choices.length > 0 && !busy && (
                <div className="flex flex-wrap gap-1.5">
                  {it.choices.map((c) => (
                    <button key={c} onClick={() => send(c)}
                      className="text-[13px] text-ink px-3 h-8 rounded-full border border-line hover:border-lineStrong hover:bg-paper/60">
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {busy && (
          <div className="flex items-center gap-2 text-[13px] text-muted" aria-live="polite">
            <span className="w-1.5 h-1.5 rounded-full bg-muted animate-pulse" /> Working on it…
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-line p-3">
        {recording ? (
          <div className="flex items-center gap-3 h-11 px-1">
            <span className="w-2 h-2 rounded-full bg-danger animate-pulse" aria-hidden />
            <span className="flex-1 text-[14px] text-ink tabular-nums">Listening… {Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, "0")}</span>
            <button onClick={cancelRecording} className="h-8 px-2.5 rounded-md text-[13px] text-muted hover:text-ink hover:bg-ink/[0.05]">Cancel</button>
            <button onClick={toggleMic} className="h-8 px-3 rounded-md bg-primary text-onPrimary text-[13px] font-medium flex items-center gap-1.5">
              <Square size={12} fill="currentColor" /> Send
            </button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              rows={1}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = Math.min(e.target.scrollHeight, 144) + "px";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder="Ask or tell the assistant…"
              aria-label="Message the assistant"
              className="flex-1 resize-none rounded-md border border-line bg-surface px-3 py-2 text-[14px] text-ink placeholder:text-faint focus:outline-none focus:border-lineStrong max-h-36"
            />
            {voiceSupported() && (
              <button onClick={toggleMic} disabled={busy} aria-label="Speak a request" title="Speak a request"
                className="h-9 w-9 shrink-0 rounded-md border border-line flex items-center justify-center text-muted hover:text-ink hover:border-lineStrong disabled:opacity-45">
                <Mic size={17} />
              </button>
            )}
            <button onClick={() => send(input)} disabled={busy || !input.trim()} aria-label="Send"
              className="h-9 w-9 shrink-0 rounded-md bg-primary text-onPrimary flex items-center justify-center hover:bg-primaryDark disabled:opacity-45">
              <ArrowUp size={17} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { Check, Circle, CircleDot, CornerDownRight, TriangleAlert } from "lucide-react";
import type { AiCard, AiPlanStep } from "@/lib/api";
import type { TimelineItem } from "@/lib/jarvis";

// Pieces of the assistant's dark interface, shared by the home page and the dock.
// Colours are fixed (not theme tokens): the assistant always sits on its own dark surface.

export function Steps({ items, limit }: { items: TimelineItem[]; limit?: number }) {
  const shown = limit ? items.slice(-limit) : items;
  return (
    <ol className="space-y-1.5">
      {shown.map((it, i) => {
        if (it.kind === "you") {
          return (
            <li key={i} className="jv-in flex items-start gap-2 text-[14px] text-white/90 pt-2">
              <CornerDownRight size={14} className="mt-1 text-teal-300/70 shrink-0" />
              <span>{it.voice && it.text === "Voice request" ? <span className="text-white/50">Voice request</span> : it.text}</span>
            </li>
          );
        }
        if (it.kind === "step") {
          return (
            <li key={i} className="jv-in flex items-center gap-2 text-[13px] text-white/55">
              {it.problem ? <TriangleAlert size={13} className="text-amber-300/80 shrink-0" /> : <Check size={13} className="text-teal-300 shrink-0" />}
              <span className="truncate">{it.text}</span>
              {it.view && <span className="text-[11px] text-teal-300/50 shrink-0">opened</span>}
            </li>
          );
        }
        if (it.kind === "error") return <li key={i} className="jv-in text-[13px] text-rose-300">{it.text}</li>;
        return <li key={i} className="jv-in text-[15px] leading-relaxed text-white whitespace-pre-line pt-1">{it.text}</li>;
      })}
    </ol>
  );
}

export function Plan({ plan }: { plan: AiPlanStep[] }) {
  return (
    <ol className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 space-y-1.5">
      {plan.map((s, i) => (
        <li key={i} className="flex items-start gap-2 text-[13px]">
          {s.status === "done" ? <Check size={14} className="mt-0.5 text-teal-300 shrink-0" />
            : s.status === "doing" ? <CircleDot size={14} className="mt-0.5 text-cyan-300 shrink-0 animate-pulse" />
              : <Circle size={14} className="mt-0.5 text-white/30 shrink-0" />}
          <span className={s.status === "done" ? "text-white/40 line-through" : "text-white/85"}>{s.step}</span>
        </li>
      ))}
    </ol>
  );
}

export function Cards({ cards, onConfirm, onCancel, onConfirmAll }: {
  cards: AiCard[]; onConfirm: (c: AiCard) => void; onCancel: (c: AiCard) => void; onConfirmAll: () => void;
}) {
  if (!cards.length) return null;
  const pending = cards.filter((c) => c.status === "pending");
  return (
    <div className="space-y-2.5">
      {cards.map((card) => (
        <div key={card.id} className="jv-in rounded-xl border border-white/10 bg-white/[0.04] backdrop-blur overflow-hidden">
          <div className="px-3.5 pt-3 pb-2.5">
            <p className="text-[13px] font-semibold text-white">{card.title}</p>
            {card.after && card.after.length > 0 && card.status === "pending" && (
              <p className="text-xs text-white/45 mt-0.5">Also does first: {card.after.join(", ")}</p>
            )}
            <dl className="mt-2 grid grid-cols-[minmax(72px,auto)_1fr] gap-x-3 gap-y-1 text-[13px]">
              {card.lines.map(([label, value], i) => (
                <div key={i} className="contents">
                  <dt className="text-white/45">{label}</dt>
                  <dd className="text-white/90 tabular-nums break-words whitespace-pre-line">{value}</dd>
                </div>
              ))}
            </dl>
            {card.warnings?.map((w, i) => <p key={i} className="mt-2 text-xs text-amber-300">{w}</p>)}
          </div>
          <div className="px-3.5 py-2 border-t border-white/10 flex items-center gap-2 min-h-[42px]">
            {card.status === "pending" && (
              <>
                <button onClick={() => onConfirm(card)} className="h-7 px-3 rounded-md bg-teal-300 text-[#04110f] text-[13px] font-semibold hover:bg-teal-200">Confirm</button>
                <button onClick={() => onCancel(card)} className="h-7 px-2.5 rounded-md text-[13px] text-white/55 hover:text-white hover:bg-white/10">Cancel</button>
              </>
            )}
            {card.status === "working" && <span className="text-[13px] text-white/55">Working…</span>}
            {card.status === "done" && (
              <span className="flex items-center gap-1.5 text-[13px] text-teal-300">
                <Check size={14} /> {card.message}
                {card.link && <Link href={card.link} className="ml-1 underline underline-offset-2 text-teal-200">Open</Link>}
              </span>
            )}
            {["failed", "expired", "missing"].includes(card.status) && <span className="text-[13px] text-rose-300">{card.message}</span>}
            {card.status === "cancelled" && <span className="text-[13px] text-white/45">{card.message || "Cancelled."}</span>}
          </div>
        </div>
      ))}
      {pending.length > 1 && (
        <button onClick={onConfirmAll} className="h-8 px-3 rounded-md bg-teal-300 text-[#04110f] text-[13px] font-semibold hover:bg-teal-200">
          Confirm all ({pending.length})
        </button>
      )}
    </div>
  );
}

export function Choices({ choices, onPick }: { choices: string[]; onPick: (c: string) => void }) {
  if (!choices.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {choices.map((c) => (
        <button key={c} onClick={() => onPick(c)}
          className="text-[13px] text-white/85 px-3 h-8 rounded-full border border-white/15 hover:border-teal-300/60 hover:text-white bg-white/[0.03]">
          {c}
        </button>
      ))}
    </div>
  );
}

export function statusLine(phase: string, name: string, wake: boolean) {
  if (phase === "listening") return "Listening…";
  if (phase === "thinking") return "Working on it…";
  if (phase === "speaking") return "Speaking";
  if (phase === "error") return "Something went wrong";
  return wake ? `Say “${name}” or tap the ring` : "Tap the ring and speak, or type below";
}

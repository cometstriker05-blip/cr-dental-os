"use client";

import { useState } from "react";
import { Choice, useAction } from "@/components/client";
import { Button } from "@/components/ui";
import { inr } from "@/lib/format";
import { recordPayment } from "./actions";

export function PayForm({ patientId, due, suggested }: { patientId: number; due: number; suggested: number }) {
  const { run, pending } = useAction();
  const [amount, setAmount] = useState(String(suggested));
  const [method, setMethod] = useState("UPI");
  const n = Number(amount) || 0;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted">₹</span>
        <input className="input w-[140px] pl-7 tnum font-medium" inputMode="numeric" value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} aria-label="Amount received" />
      </div>
      <Choice value={method} onChange={setMethod} options={["UPI", "Cash", "Card"].map((m) => ({ value: m, label: m }))} />
      {n !== due && <button onClick={() => setAmount(String(due))} className="text-[13px] text-brand font-medium hover:underline">Full {inr(due)}</button>}
      <Button variant="primary" className="ml-auto" disabled={pending || n <= 0}
        onClick={() => run(() => recordPayment(patientId, n, method), (r: { url?: string }) => { if (r.url) window.open(r.url, "_blank"); })}>
        Save payment and send receipt
      </Button>
    </div>
  );
}

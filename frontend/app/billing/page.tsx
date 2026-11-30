"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { MessageCircle, Plus, Printer, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import StatCard from "@/components/StatCard";
import StatusBadge from "@/components/StatusBadge";
import { PaidBar } from "@/components/Status";
import Modal from "@/components/Modal";
import SlideOver from "@/components/SlideOver";
import PatientPicker, { type PickedPatient } from "@/components/PatientPicker";
import { REASONS } from "@/components/BookingModal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { printInvoice, PAYMENT_METHODS } from "@/lib/print";
import { formatDate, formatINR, phoneForLinks } from "@/lib/format";
import { feeFor, feeNames, getClinic } from "@/lib/clinic";
import Segmented from "@/components/Segmented";

type Line = { description: string; quantity: number; unit_price: string; tax_percent: string };
const EMPTY_LINE: Line = { description: "", quantity: 1, unit_price: "", tax_percent: "0" };
const METHOD_KEYS = ["cash", "upi", "card", "bank_transfer", "insurance"] as const;

function MethodPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Payment method">
      {METHOD_KEYS.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={`px-3 h-8 rounded-md border text-[13px] ${value === m ? "border-clinical/50 bg-clinical/[0.08] text-clinical font-medium" : "border-line bg-surface text-muted hover:text-ink hover:border-lineStrong"}`}
        >
          {PAYMENT_METHODS[m]}
        </button>
      ))}
    </div>
  );
}

function balance(inv: any) {
  return Math.max(0, (Number(inv.total) || 0) - (Number(inv.amount_paid) || 0));
}

function receiptText(inv: any) {
  const lines = [
    `${getClinic().clinic_name} \u00b7 ${inv.invoice_number}`,
    `Patient: ${inv.patient_name || ""}`,
    `Total: ${formatINR(inv.total, { paise: true })}`,
    `Paid: ${formatINR(inv.amount_paid, { paise: true })}`,
  ];
  if (balance(inv) > 0.005) lines.push(`Balance due: ${formatINR(balance(inv), { paise: true })}`);
  lines.push("Thank you!");
  return lines.join("\n");
}

function BillingInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { toast } = useToast();

  const [me, setMe] = useState<any>(null);
  const [summary, setSummary] = useState<any>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"all" | "outstanding" | "paid">(params.get("filter") === "outstanding" ? "outstanding" : "all");
  const [search, setSearch] = useState("");

  const [selected, setSelected] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  const [payRef, setPayRef] = useState("");
  const [paying, setPaying] = useState(false);

  // New invoice
  const [showForm, setShowForm] = useState(false);
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([{ ...EMPTY_LINE }]);
  const [discount, setDiscount] = useState("");
  const [notes, setNotes] = useState("");
  const [collectNow, setCollectNow] = useState(true);
  const [newMethod, setNewMethod] = useState("cash");
  const [newPayAmount, setNewPayAmount] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const q: Record<string, string> = {};
    if (tab === "outstanding") q.outstanding = "true";
    if (tab === "paid") q.status_filter = "paid";
    if (search.trim()) q.search = search.trim();
    try {
      const [inv, sum] = await Promise.all([api.listInvoices(q), api.billingSummary()]);
      setInvoices(inv);
      setSummary(sum);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setLoading(false);
    }
  }, [tab, search, toast]);

  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, search]);
  useEffect(() => { api.me().then(setMe).catch(() => {}); }, []);

  // Deep link from a completed appointment / quick action:
  // /billing?new=1[&patient=<id>][&appointment=<id>]
  useEffect(() => {
    const invoiceId = params.get("invoice");
    if (invoiceId) {
      api.getInvoice(invoiceId).then(openInvoice).catch(() => {});
      router.replace("/billing");
      return;
    }
    if (!params.get("new")) return;
    const pid = params.get("patient");
    const aid = params.get("appointment");
    openNewInvoice();
    if (pid) api.getPatient(pid).then(setPatient).catch(() => {});
    if (aid) {
      setAppointmentId(aid);
      api.getAppointment(aid).then((a) => {
        if (a.reason) setLines([{ ...EMPTY_LINE, description: a.reason, unit_price: String(feeFor(a.reason) ?? "") }]);
      }).catch(() => {});
    }
    router.replace("/billing");
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  function openNewInvoice() {
    setPatient(null);
    setAppointmentId(null);
    setLines([{ ...EMPTY_LINE }]);
    setDiscount("");
    setNotes("");
    setCollectNow(true);
    setNewMethod("cash");
    setNewPayAmount("");
    setFormError(null);
    setShowForm(true);
  }

  const totals = useMemo(() => {
    const subtotal = lines.reduce((s, l) => s + l.quantity * (Number(l.unit_price) || 0), 0);
    const tax = lines.reduce((s, l) => s + l.quantity * (Number(l.unit_price) || 0) * ((Number(l.tax_percent) || 0) / 100), 0);
    const total = Math.max(0, subtotal + tax - (Number(discount) || 0));
    return { subtotal, tax, total };
  }, [lines, discount]);

  function updateLine(i: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, idx) => {
      if (idx !== i) return l;
      const next = { ...l, ...patch };
      // Picking a treatment from the fee list fills its usual price, unless one was typed.
      if (patch.description !== undefined && !l.unit_price) {
        const fee = feeFor(patch.description);
        if (fee != null) next.unit_price = String(fee);
      }
      return next;
    }));
  }

  async function createInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!patient) return setFormError("Choose a patient.");
    const items = lines
      .filter((l) => l.description.trim())
      .map((l) => ({
        description: l.description.trim(),
        quantity: l.quantity,
        unit_price: Number(l.unit_price) || 0,
        tax_percent: Number(l.tax_percent) || 0,
      }));
    if (items.length === 0) return setFormError("Add at least one treatment or service.");
    const pay = Number(newPayAmount || totals.total);
    setSaving(true);
    setFormError(null);
    try {
      const inv = await api.createInvoice({
        patient_id: patient.id,
        appointment_id: appointmentId,
        items,
        discount: Number(discount) || 0,
        notes: notes.trim() || null,
        payment: collectNow && totals.total > 0 && pay > 0 ? { amount: pay, method: newMethod } : null,
      });
      setShowForm(false);
      toast(`Invoice ${inv.invoice_number} created`, "success");
      setSelected(inv);
      load();
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function openInvoice(inv: any) {
    setSelected(inv);
    setPayAmount(balance(inv) > 0 ? String(balance(inv)) : "");
    setPayMethod("cash");
    setPayRef("");
  }

  async function recordPayment(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(payAmount);
    if (!selected || !amount) return;
    setPaying(true);
    try {
      const updated = await api.addPayment(selected.id, { amount, method: payMethod, reference: payRef.trim() || null });
      setSelected(updated);
      setPayAmount(balance(updated) > 0 ? String(balance(updated)) : "");
      setPayRef("");
      toast(`${formatINR(amount)} received via ${PAYMENT_METHODS[payMethod]}`, "success");
      load();
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setPaying(false);
    }
  }

  async function voidPayment(p: any) {
    if (!confirm(`Remove the ${formatINR(p.amount)} ${PAYMENT_METHODS[p.method] || p.method} payment from ${formatDate(p.paid_at)}?`)) return;
    try {
      const updated = await api.voidPayment(p.id);
      setSelected(updated);
      toast("Payment removed", "success");
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  const canBill = me && ["admin", "receptionist"].includes(me.role);
  const methodBreakdown = summary
    ? Object.entries(summary.by_method_this_month || {})
        .sort((a: any, b: any) => b[1] - a[1])
        .map(([m, v]) => `${PAYMENT_METHODS[m] || m} ${formatINR(v as number)}`)
        .join(" · ")
    : "";

  return (
    <div>
      <PageHeader
        title="Billing"
        actions={<>{canBill && <Button onClick={openNewInvoice}><Plus size={16} /> New invoice</Button>}</>}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
        <StatCard label="Collected today" value={formatINR(summary?.collected_today)} />
        <StatCard
          label="Collected this month"
          value={formatINR(summary?.collected_this_month)}
          sub={methodBreakdown || "No payments yet this month"}
        />
        <StatCard
          label="Outstanding"
          value={formatINR(summary?.outstanding_total)}
          sub={`${summary?.outstanding_count ?? 0} unpaid invoice${summary?.outstanding_count === 1 ? "" : "s"}`}
          tone={summary?.outstanding_total > 0 ? "warning" : undefined}
        />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
        <Segmented label="Invoice filter" value={tab} onChange={setTab} options={[["all", "All"], ["outstanding", "Unpaid"], ["paid", "Paid"]] as const} />
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
          <input
            type="search"
            aria-label="Search invoices"
            placeholder="Search patient, phone or invoice number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full border rounded-md pl-8 pr-3 h-8 text-[13px] bg-surface text-ink"
          />
        </div>
      </div>

      {/* Phones get a compact card list; the table needs more width than a phone has. */}
      <ul className="sm:hidden border border-line rounded-xl bg-surface divide-y divide-line">
        {!loading && invoices.length === 0 && (
          <li className="px-4 py-10 text-center text-sm text-muted">
            {search ? "No invoices match your search." : tab === "outstanding" ? "Nothing outstanding. Every invoice is settled." : "No invoices yet."}
          </li>
        )}
        {invoices.map((inv) => (
          <li key={inv.id}>
            <button onClick={() => openInvoice(inv)} className="w-full text-left px-4 py-3 flex items-start justify-between gap-3 hover:bg-paper">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink truncate">{inv.patient_name || "Unknown patient"}</p>
                <p className="tabular-nums text-xs text-muted">{inv.invoice_number} · {formatDate(inv.created_at)}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="tabular-nums text-sm text-ink">{formatINR(inv.total)}</p>
                <PaidBar paid={Number(inv.amount_paid) || 0} total={Number(inv.total) || 0} className="w-20 ml-auto my-1" />
                {balance(inv) > 0 ? <p className="tabular-nums text-xs text-amber-700 dark:text-amber-300">{formatINR(balance(inv))} due</p> : <p className="text-xs text-emerald-700 dark:text-emerald-300">Paid</p>}
              </div>
            </button>
          </li>
        ))}
      </ul>

      <div className="hidden sm:block border border-line rounded-xl bg-surface overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted border-b border-line bg-paper/50">
              <th className="px-4 h-9 font-medium">Patient</th>
              <th className="px-3 h-9 font-medium">Invoice</th>
              <th className="px-3 h-9 font-medium">Date</th>
              <th className="px-3 h-9 font-medium text-right">Amount</th>
              <th className="px-3 h-9 font-medium text-right">Paid</th>
              <th className="px-4 h-9 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {!loading && invoices.length === 0 && (
              <tr><td colSpan={6} className="px-5 py-10 text-center text-muted">
                {search ? "No invoices match your search." : tab === "outstanding" ? "Nothing outstanding. Every invoice is settled." : "No invoices yet."}
              </td></tr>
            )}
            {invoices.map((inv) => (
              <tr key={inv.id} onClick={() => openInvoice(inv)} className="cursor-pointer hover:bg-paper/70">
                <td className="px-4 py-2.5 text-ink font-medium">{inv.patient_name || "Unknown patient"}</td>
                <td className="px-3 py-2.5 text-muted tabular-nums text-[13px] whitespace-nowrap">{inv.invoice_number}</td>
                <td className="px-3 py-2.5 text-muted text-[13px] whitespace-nowrap">{formatDate(inv.created_at)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink">{formatINR(inv.total)}</td>
                <td className="px-3 py-2.5 w-40">
                  <PaidBar paid={Number(inv.amount_paid) || 0} total={Number(inv.total) || 0} />
                  <span className={`block mt-1 text-right tabular-nums text-xs ${balance(inv) > 0 ? "text-amber-700 dark:text-amber-300 font-medium" : "text-emerald-700 dark:text-emerald-300"}`}>
                    {balance(inv) > 0 ? `${formatINR(balance(inv))} due` : "Paid in full"}
                  </span>
                </td>
                <td className="px-4 py-2.5"><StatusBadge status={inv.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Invoice detail */}
      <SlideOver
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.invoice_number || "Invoice"}
        footer={selected && (
          <>
            <Button variant="outline" className="flex-1" onClick={() => printInvoice(selected)}><Printer size={15} /> Print</Button>
            {selected.patient_phone && (
              <Button asChild variant="outline" className="flex-1">
                <a href={`https://wa.me/${phoneForLinks(selected.patient_phone)}?text=${encodeURIComponent(receiptText(selected))}`} target="_blank" rel="noreferrer">
                  <MessageCircle size={15} /> Send receipt
                </a>
              </Button>
            )}
          </>
        )}
      >
        {selected && (
          <div className="space-y-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <Link href={`/patients/${selected.patient_id}`} className="font-semibold text-ink hover:underline underline-offset-2">
                  {selected.patient_name || "Patient"}
                </Link>
                <p className="text-xs text-muted">{formatDate(selected.created_at)}{selected.patient_phone ? ` · ${selected.patient_phone}` : ""}</p>
              </div>
              <StatusBadge status={selected.status} />
            </div>

            <div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-line">
                  {(selected.items || []).map((it: any) => (
                    <tr key={it.id}>
                      <td className="py-2 text-ink">
                        {it.description}
                        {it.quantity > 1 && <span className="text-muted"> × {it.quantity}</span>}
                        {it.tax_percent > 0 && <span className="text-muted text-xs"> (+{it.tax_percent}% GST)</span>}
                      </td>
                      <td className="py-2 text-right tabular-nums">{formatINR(it.quantity * it.unit_price, { paise: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <dl className="mt-3 space-y-1 text-sm">
                {selected.tax_total > 0 && <div className="flex justify-between text-muted"><dt>GST</dt><dd className="tabular-nums">{formatINR(selected.tax_total, { paise: true })}</dd></div>}
                {selected.discount > 0 && <div className="flex justify-between text-muted"><dt>Discount</dt><dd className="tabular-nums">−{formatINR(selected.discount, { paise: true })}</dd></div>}
                <div className="flex justify-between font-semibold text-ink border-t border-line pt-2"><dt>Total</dt><dd className="tabular-nums">{formatINR(selected.total, { paise: true })}</dd></div>
                <div className="flex justify-between text-muted"><dt>Paid</dt><dd className="tabular-nums">{formatINR(selected.amount_paid, { paise: true })}</dd></div>
                <PaidBar paid={Number(selected.amount_paid) || 0} total={Number(selected.total) || 0} className="!h-2 my-1" />
                <div className={`flex justify-between font-semibold ${balance(selected) > 0 ? "text-warning" : "text-success"}`}>
                  <dt>{balance(selected) > 0 ? "Balance due" : "Fully paid"}</dt>
                  <dd className="tabular-nums">{balance(selected) > 0 ? formatINR(balance(selected), { paise: true }) : ""}</dd>
                </div>
              </dl>
              {selected.notes && <p className="mt-3 text-xs text-muted whitespace-pre-wrap">{selected.notes}</p>}
            </div>

            {(selected.payments || []).length > 0 && (
              <div>
                <p className="text-xs text-muted mb-2">Payments</p>
                <ul className="space-y-1.5">
                  {selected.payments.map((p: any) => (
                    <li key={p.id} className="flex items-center justify-between text-sm">
                      <span className="text-ink">
                        {formatINR(p.amount, { paise: true })} <span className="text-muted">· {PAYMENT_METHODS[p.method] || p.method}{p.reference ? ` · ${p.reference}` : ""} · {formatDate(p.paid_at)}</span>
                      </span>
                      {me?.role === "admin" && (
                        <button onClick={() => voidPayment(p)} className="text-[13px] text-muted hover:text-danger">Remove</button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canBill && balance(selected) > 0 && (
              <form onSubmit={recordPayment} className="border border-line rounded-lg p-4 space-y-3 bg-paper/60">
                <p className="text-sm font-medium text-ink">Record a payment</p>
                <MethodPicker value={payMethod} onChange={setPayMethod} />
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">₹</span>
                    <input type="number" min={0} step="0.01" required aria-label="Amount" value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full border border-line rounded-md pl-7 pr-3 py-2 text-sm bg-surface text-ink" />
                  </div>
                  {payMethod !== "cash" && (
                    <input placeholder="Ref / UTR" aria-label="Reference" value={payRef} onChange={(e) => setPayRef(e.target.value)}
                      className="w-32 border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
                  )}
                </div>
                <Button type="submit" className="w-full" disabled={paying || !Number(payAmount)}>
                  {paying ? "Saving…" : `Receive ${formatINR(Number(payAmount) || 0)}`}
                </Button>
              </form>
            )}
          </div>
        )}
      </SlideOver>

      {/* New invoice */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title="New invoice" wide>
        <form onSubmit={createInvoice} className="space-y-5">
          <div>
            <Label>Patient</Label>
            <PatientPicker value={patient} onChange={setPatient} autoFocus={!patient} />
          </div>

          <div>
            <Label>Treatments &amp; services</Label>
            <datalist id="procedures">{Array.from(new Set([...feeNames(), ...REASONS])).map((r) => <option key={r} value={r} />)}</datalist>
            <div className="space-y-2">
              <div className="hidden sm:grid grid-cols-[1fr_4rem_7rem_5rem_1.5rem] gap-2 text-xs text-muted px-1">
                <span>Description</span><span>Qty</span><span>Price (₹)</span><span>GST %</span><span />
              </div>
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_4rem_7rem_5rem_1.5rem] gap-2 items-center">
                  <input list="procedures" required placeholder="e.g. Root canal (tooth 36)" aria-label="Description"
                    value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })}
                    className="col-span-2 sm:col-span-1 border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
                  <input type="number" min={1} aria-label="Quantity" value={l.quantity}
                    onChange={(e) => updateLine(i, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                    className="border border-line rounded-md px-2 py-2 text-sm bg-surface text-ink" />
                  <input type="number" min={0} step="0.01" required aria-label="Price" placeholder="0" value={l.unit_price}
                    onChange={(e) => updateLine(i, { unit_price: e.target.value })}
                    className="border border-line rounded-md px-2 py-2 text-sm bg-surface text-ink" />
                  <input type="number" min={0} max={100} step="0.01" aria-label="GST percent" value={l.tax_percent}
                    onChange={(e) => updateLine(i, { tax_percent: e.target.value })}
                    className="border border-line rounded-md px-2 py-2 text-sm bg-surface text-ink" />
                  <button type="button" aria-label="Remove line" disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                    className="h-8 w-6 inline-flex items-center justify-center text-faint hover:text-danger disabled:opacity-30"><X size={15} /></button>
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setLines((p) => [...p, { ...EMPTY_LINE }])} className="text-[13px] font-medium text-clinical hover:underline mt-2">
              Add another line
            </button>
            <p className="text-xs text-muted mt-1">Most dental treatment is GST-exempt. Leave GST at 0 unless the item is taxable.</p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="inv-discount">Discount (₹)</Label>
              <input id="inv-discount" type="number" min={0} step="0.01" placeholder="0" value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
            </div>
            <div>
              <Label htmlFor="inv-notes">Note on invoice (optional)</Label>
              <input id="inv-notes" value={notes} onChange={(e) => setNotes(e.target.value)}
                className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink" />
            </div>
          </div>

          <dl className="border-t border-line pt-3 space-y-1 text-sm">
            <div className="flex justify-between text-muted"><dt>Subtotal</dt><dd className="tabular-nums">{formatINR(totals.subtotal, { paise: true })}</dd></div>
            {totals.tax > 0 && <div className="flex justify-between text-muted"><dt>GST</dt><dd className="tabular-nums">{formatINR(totals.tax, { paise: true })}</dd></div>}
            {Number(discount) > 0 && <div className="flex justify-between text-muted"><dt>Discount</dt><dd className="tabular-nums">−{formatINR(Number(discount), { paise: true })}</dd></div>}
            <div className="flex justify-between text-lg font-semibold text-ink"><dt>Total</dt><dd className="tabular-nums">{formatINR(totals.total, { paise: true })}</dd></div>
          </dl>

          {totals.total > 0 && (
            <div className="border border-line rounded-lg p-4 space-y-3 bg-paper/60">
              <label className="flex items-center gap-2 text-sm text-ink font-medium">
                <input type="checkbox" checked={collectNow} onChange={(e) => setCollectNow(e.target.checked)} />
                Collect payment now
              </label>
              {collectNow && (
                <>
                  <MethodPicker value={newMethod} onChange={setNewMethod} />
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">₹</span>
                    <input type="number" min={0} step="0.01" aria-label="Amount received"
                      placeholder={totals.total.toFixed(2)} value={newPayAmount} onChange={(e) => setNewPayAmount(e.target.value)}
                      className="w-full border border-line rounded-md pl-7 pr-3 py-2 text-sm bg-surface text-ink" />
                  </div>
                  <p className="text-[11px] text-muted">Leave blank to receive the full amount. Enter less for a part payment.</p>
                </>
              )}
            </div>
          )}

          {formError && <p role="alert" className="text-sm text-danger">{formError}</p>}
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? "Creating…" : collectNow && totals.total > 0 ? `Create invoice & receive ${formatINR(Number(newPayAmount) || totals.total)}` : "Create invoice"}
          </Button>
        </form>
      </Modal>
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense>
      <BillingInner />
    </Suspense>
  );
}

"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatCard from "@/components/StatCard";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";
import { printInvoice } from "@/lib/print";
import { inr } from "@/lib/utils";

export default function BillingPage() {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patientId, setPatientId] = useState("");
  const [items, setItems] = useState([{ description: "", quantity: 1, unit_price: 0, tax_percent: 18 }]);
  const [payAmount, setPayAmount] = useState<Record<string, string>>({});
  const [successInvoice, setSuccessInvoice] = useState<any | null>(null);

  async function loadAll() {
    try {
      const [inv, pats] = await Promise.all([api.listInvoices(), api.listPatients()]);
      setInvoices(inv);
      setPatients(pats);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const balanceOf = (i: any) => num(i.total) - num(i.amount_paid);

  const collected = invoices.reduce((sum, i) => sum + num(i.amount_paid), 0);
  // Clamped per invoice. Summing the raw balance let an overpaid invoice cancel
  // out genuinely unpaid ones, which is how "Outstanding" came out negative.
  const outstanding = invoices.reduce((sum, i) => sum + Math.max(0, balanceOf(i)), 0);
  // The other half of that: money taken beyond what was billed. Real money, so
  // it gets its own line instead of quietly reducing what patients still owe.
  const overpaid = invoices.reduce((sum, i) => sum + Math.max(0, -balanceOf(i)), 0);

  const patientName = (id: string) => patients.find((p) => p.id === id)?.full_name || "Unknown patient";

  function updateItem(idx: number, field: string, value: any) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it)));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.createInvoice({ patient_id: patientId, items });
      setPatientId("");
      setItems([{ description: "", quantity: 1, unit_price: 0, tax_percent: 18 }]);
      setShowForm(false);
      loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function handlePay(inv: any) {
    const amount = Number(payAmount[inv.id] || 0);
    if (!amount) return;
    try {
      const updated = await api.addPayment(inv.id, { amount, method: "cash" });
      setPayAmount({ ...payAmount, [inv.id]: "" });
      loadAll();
      setSuccessInvoice({ ...updated, lastPayment: amount });
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Sales</h2>
          <p className="text-sm text-muted">Invoices, payments, and outstanding balances.</p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150"
        >
          + New invoice
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <StatCard
          label="Total collected"
          value={inr(collected)}
          sub={`Across all ${invoices.length} invoice${invoices.length === 1 ? "" : "s"}`}
          tone="success"
        />
        <StatCard
          label="Outstanding"
          value={inr(outstanding)}
          sub={overpaid > 0 ? `Plus ${inr(overpaid)} overpaid — please review` : undefined}
          tone={outstanding > 0 ? "warning" : "success"}
        />
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {invoices.length === 0 && <p className="px-5 py-4 text-sm text-muted">No invoices yet.</p>}
        {invoices.map((inv) => (
          <div key={inv.id} className="px-5 py-4 text-sm">
            <div className="flex items-center justify-between mb-1">
              <div>
                <span className="text-ink font-medium">{patientName(inv.patient_id)}</span>
                <span className="text-muted text-xs ml-2">{inv.invoice_number}</span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => printInvoice(inv, patients.find((p) => p.id === inv.patient_id))}
                  className="text-xs text-primary hover:underline"
                >
                  Print receipt
                </button>
                <StatusBadge status={inv.status} />
              </div>
            </div>
            <p className="text-muted text-xs mb-2">
              Total {inr(inv.total)} · Paid {inr(inv.amount_paid)} · Balance {inr(balanceOf(inv))}
              {balanceOf(inv) < 0 && <span className="text-danger"> (overpaid)</span>}
            </p>
            {balanceOf(inv) > 0 && (
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Payment amount"
                  value={payAmount[inv.id] || ""}
                  onChange={(e) => setPayAmount({ ...payAmount, [inv.id]: e.target.value })}
                  className="border border-line rounded-md px-2 py-1.5 text-xs w-40"
                />
                <button
                  onClick={() => handlePay(inv)}
                  className="text-xs bg-primary text-white px-3 py-1.5 rounded-md hover:bg-primaryDark"
                >
                  Record payment
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New invoice" wide>
        <form onSubmit={handleCreate} className="space-y-3">
          <select
            required
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
            className="w-full border border-line rounded-md px-3 py-2 text-sm"
          >
            <option value="">Select patient</option>
            {patients.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>

          {items.map((it, idx) => (
            <div key={idx} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input
                required
                placeholder="Description"
                value={it.description}
                onChange={(e) => updateItem(idx, "description", e.target.value)}
                className="col-span-2 w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
              <input
                required
                type="number"
                min={1}
                value={it.quantity}
                onChange={(e) => updateItem(idx, "quantity", Number(e.target.value))}
                className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
              <input
                required
                type="number"
                min={0}
                step="0.01"
                placeholder="Unit price"
                value={it.unit_price}
                onChange={(e) => updateItem(idx, "unit_price", Number(e.target.value))}
                className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm"
              />
            </div>
          ))}

          <button
            type="button"
            onClick={() => setItems([...items, { description: "", quantity: 1, unit_price: 0, tax_percent: 18 }])}
            className="text-sm text-primary hover:underline"
          >
            + Add line item
          </button>

          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">
            Create invoice
          </button>
        </form>
      </Modal>

      <Modal open={!!successInvoice} onClose={() => setSuccessInvoice(null)} title="">
        {successInvoice && (
          <div className="text-center py-4">
            <div className="w-16 h-16 rounded-full bg-success/10 text-success flex items-center justify-center text-3xl mx-auto mb-4">
              ✓
            </div>
            <h3 className="text-xl font-serif text-ink mb-1">Payment success</h3>
            <p className="text-3xl font-serif text-ink my-3">{inr(successInvoice.lastPayment)}</p>
            <p className="text-xs text-muted mb-6">Invoice {successInvoice.invoice_number}</p>
            <div className="border border-line rounded-lg p-4 text-sm text-left space-y-2">
              <div className="flex justify-between"><span className="text-muted">Amount paid</span><span>{inr(successInvoice.amount_paid)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Balance remaining</span><span>{inr(balanceOf(successInvoice))}</span></div>
              <div className="flex justify-between"><span className="text-muted">Status</span><StatusBadge status={successInvoice.status} /></div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";

export default function PurchasesPage() {
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.listPurchaseOrders(), api.listVendors(), api.listInventoryItems()])
      .then(([po, v, i]) => {
        setPurchaseOrders(po);
        setVendors(v);
        setItems(i);
      })
      .catch((e) => setError(e.message));
  }, []);

  const vendorName = (id: string) => vendors.find((v) => v.id === id)?.name || "Unknown vendor";
  const itemName = (id: string) => items.find((i) => i.id === id)?.name || "Unknown item";

  const totalSpend = purchaseOrders.reduce(
    (sum, po) => sum + po.items.reduce((s: number, i: any) => s + i.quantity_ordered * i.unit_cost, 0),
    0
  );

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Purchases</h2>
          <p className="text-sm text-muted">All purchase orders across vendors. Total committed spend: ₹{totalSpend.toLocaleString()}</p>
        </div>
        <Link href="/stocks" className="text-sm text-primary hover:underline">Manage in Stocks →</Link>
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {purchaseOrders.length === 0 && <p className="px-5 py-4 text-sm text-muted">No purchase orders yet.</p>}
        {purchaseOrders.map((po) => (
          <div key={po.id} className="px-5 py-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-ink">{vendorName(po.vendor_id)}</span>
              <StatusBadge status={po.status} />
            </div>
            <p className="text-xs text-muted">
              {po.items.map((i: any) => `${itemName(i.item_id)} ×${i.quantity_ordered}`).join(", ")}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

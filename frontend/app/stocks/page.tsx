"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatCard from "@/components/StatCard";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";

export default function StocksPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [tab, setTab] = useState<"inventory" | "order">("inventory");
  const [error, setError] = useState<string | null>(null);

  const [showItemForm, setShowItemForm] = useState(false);
  const [showVendorForm, setShowVendorForm] = useState(false);
  const [showPOForm, setShowPOForm] = useState(false);

  const [itemForm, setItemForm] = useState({ name: "", category: "consumable", unit: "unit", quantity_on_hand: 0, reorder_threshold: 0, unit_cost: 0, vendor_id: "" });
  const [vendorForm, setVendorForm] = useState({ name: "", phone: "", email: "" });
  const [poForm, setPoForm] = useState({ vendor_id: "", item_id: "", quantity_ordered: 1, unit_cost: 0 });
  const [receiveAmount, setReceiveAmount] = useState<Record<string, string>>({});

  async function loadAll() {
    try {
      const [i, v, po] = await Promise.all([
        api.listInventoryItems(),
        api.listVendors(),
        api.listPurchaseOrders(),
      ]);
      setItems(i);
      setVendors(v);
      setPurchaseOrders(po);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const totalAssetValue = items.reduce((sum, i) => sum + i.quantity_on_hand * i.unit_cost, 0);
  const inStock = items.filter((i) => i.quantity_on_hand > i.reorder_threshold).length;
  const lowStock = items.filter((i) => i.quantity_on_hand > 0 && i.quantity_on_hand <= i.reorder_threshold).length;
  const outOfStock = items.filter((i) => i.quantity_on_hand <= 0).length;

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createInventoryItem({ ...itemForm, vendor_id: itemForm.vendor_id || undefined });
      setShowItemForm(false);
      setItemForm({ name: "", category: "consumable", unit: "unit", quantity_on_hand: 0, reorder_threshold: 0, unit_cost: 0, vendor_id: "" });
      toast("Item added", "success");
      loadAll();
    } catch (e: any) {
      setError(e.message);
      toast(e.message || "Could not add item", "error");
    }
  }

  async function handleCreateVendor(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createVendor(vendorForm);
      setShowVendorForm(false);
      setVendorForm({ name: "", phone: "", email: "" });
      toast("Vendor added", "success");
      loadAll();
    } catch (e: any) {
      setError(e.message);
      toast(e.message || "Could not add vendor", "error");
    }
  }

  async function handleCreatePO(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createPurchaseOrder({
        vendor_id: poForm.vendor_id,
        items: [{ item_id: poForm.item_id, quantity_ordered: poForm.quantity_ordered, unit_cost: poForm.unit_cost }],
      });
      setShowPOForm(false);
      setPoForm({ vendor_id: "", item_id: "", quantity_ordered: 1, unit_cost: 0 });
      toast("Purchase order placed", "success");
      loadAll();
    } catch (e: any) {
      setError(e.message);
      toast(e.message || "Could not place order", "error");
    }
  }

  async function handleReceive(po: any, lineItem: any) {
    const qty = Number(receiveAmount[lineItem.id] || 0);
    if (!qty) return;
    try {
      await api.receiveStock(po.id, { purchase_order_item_id: lineItem.id, quantity_received: qty });
      setReceiveAmount({ ...receiveAmount, [lineItem.id]: "" });
      loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  const itemName = (id: string) => items.find((i) => i.id === id)?.name || "Unknown item";
  const vendorName = (id: string) => vendors.find((v) => v.id === id)?.name || "Unknown vendor";

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Stocks</h2>
        <div className="flex gap-2">
          <button onClick={() => setShowVendorForm(true)} className="text-sm border border-line px-3 py-2 rounded-lg hover:bg-paper">
            + Vendor
          </button>
          {tab === "inventory" ? (
            <button onClick={() => setShowItemForm(true)} className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150">
              + Add item
            </button>
          ) : (
            <button onClick={() => setShowPOForm(true)} className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150">
              + Order Stock
            </button>
          )}
        </div>
      </div>

      <div className="border border-line rounded-xl bg-surface shadow-card p-5 mb-6 flex items-center gap-8">
        <div>
          <p className="text-xs uppercase text-muted">Total asset value</p>
          <p className="text-3xl font-serif font-semibold text-ink tracking-tight">₹{totalAssetValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p>
        </div>
        <div className="flex-1">
          <p className="text-sm text-ink mb-2">{items.length} products</p>
          <div className="flex h-2 rounded-full overflow-hidden bg-line">
            <div className="bg-success" style={{ width: `${(inStock / Math.max(items.length, 1)) * 100}%` }} />
            <div className="bg-warning" style={{ width: `${(lowStock / Math.max(items.length, 1)) * 100}%` }} />
            <div className="bg-danger" style={{ width: `${(outOfStock / Math.max(items.length, 1)) * 100}%` }} />
          </div>
          <div className="flex gap-4 mt-2 text-xs text-muted">
            <span>● In stock: {inStock}</span>
            <span>● Low stock: {lowStock}</span>
            <span>● Out of stock: {outOfStock}</span>
          </div>
        </div>
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="flex gap-6 border-b border-line mb-4">
        <button onClick={() => setTab("inventory")} className={`text-sm pb-3 border-b-2 ${tab === "inventory" ? "border-primary text-primary font-medium" : "border-transparent text-muted"}`}>
          Inventory
        </button>
        <button onClick={() => setTab("order")} className={`text-sm pb-3 border-b-2 ${tab === "order" ? "border-primary text-primary font-medium" : "border-transparent text-muted"}`}>
          Order Stock
        </button>
      </div>

      {tab === "inventory" ? (
        <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
          {items.length === 0 && <p className="px-5 py-4 text-sm text-muted">No inventory items yet.</p>}
          {items.map((i) => {
            const status = i.quantity_on_hand <= 0 ? "danger" : i.quantity_on_hand <= i.reorder_threshold ? "warning" : "success";
            return (
              <div key={i.id} className="px-5 py-3.5 flex items-center justify-between text-sm">
                <div>
                  <p className="text-ink font-medium">{i.name}</p>
                  <p className="text-muted text-xs">{i.category} · {vendorName(i.vendor_id)}</p>
                </div>
                <div className="text-right">
                  <p className="text-ink">{i.quantity_on_hand} {i.unit}</p>
                  <p className={`text-xs ${status === "danger" ? "text-danger" : status === "warning" ? "text-warning" : "text-success"}`}>
                    {status === "danger" ? "Out of stock" : status === "warning" ? "Low stock" : "In stock"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
          {purchaseOrders.length === 0 && <p className="px-5 py-4 text-sm text-muted">No purchase orders yet.</p>}
          {purchaseOrders.map((po) => (
            <div key={po.id} className="px-5 py-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-ink">{vendorName(po.vendor_id)}</span>
                <StatusBadge status={po.status} />
              </div>
              {po.items.map((line: any) => {
                const remaining = line.quantity_ordered - line.quantity_received;
                return (
                  <div key={line.id} className="flex items-center justify-between text-xs py-1.5 border-t border-line first:border-t-0">
                    <span className="text-muted">{itemName(line.item_id)} — {line.quantity_received}/{line.quantity_ordered} received</span>
                    {remaining > 0 && (
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={remaining}
                          placeholder="Qty"
                          value={receiveAmount[line.id] || ""}
                          onChange={(e) => setReceiveAmount({ ...receiveAmount, [line.id]: e.target.value })}
                          className="w-16 border border-line rounded px-2 py-1"
                        />
                        <button onClick={() => handleReceive(po, line)} className="text-primary hover:underline">
                          Receive
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      <Modal open={showItemForm} onClose={() => setShowItemForm(false)} title="Add inventory item">
        <form onSubmit={handleCreateItem} className="space-y-3">
          <input required placeholder="Item name" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Category" value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm" />
            <input placeholder="Unit (box, tube...)" value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input type="number" placeholder="Qty on hand" value={itemForm.quantity_on_hand} onChange={(e) => setItemForm({ ...itemForm, quantity_on_hand: Number(e.target.value) })} className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm" />
            <input type="number" placeholder="Reorder at" value={itemForm.reorder_threshold} onChange={(e) => setItemForm({ ...itemForm, reorder_threshold: Number(e.target.value) })} className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm" />
            <input type="number" placeholder="Unit cost" value={itemForm.unit_cost} onChange={(e) => setItemForm({ ...itemForm, unit_cost: Number(e.target.value) })} className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm" />
          </div>
          <select value={itemForm.vendor_id} onChange={(e) => setItemForm({ ...itemForm, vendor_id: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            <option value="">No vendor</option>
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">Save item</button>
        </form>
      </Modal>

      <Modal open={showVendorForm} onClose={() => setShowVendorForm(false)} title="Add vendor">
        <form onSubmit={handleCreateVendor} className="space-y-3">
          <input required placeholder="Vendor name" value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <input placeholder="Phone" value={vendorForm.phone} onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <input placeholder="Email" value={vendorForm.email} onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">Save vendor</button>
        </form>
      </Modal>

      <Modal open={showPOForm} onClose={() => setShowPOForm(false)} title="Order stock">
        <form onSubmit={handleCreatePO} className="space-y-3">
          <select required value={poForm.vendor_id} onChange={(e) => setPoForm({ ...poForm, vendor_id: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            <option value="">Select vendor</option>
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <select required value={poForm.item_id} onChange={(e) => setPoForm({ ...poForm, item_id: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm">
            <option value="">Select item</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" min={1} placeholder="Quantity" value={poForm.quantity_ordered} onChange={(e) => setPoForm({ ...poForm, quantity_ordered: Number(e.target.value) })} className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm" />
            <input required type="number" min={0} step="0.01" placeholder="Unit cost" value={poForm.unit_cost} onChange={(e) => setPoForm({ ...poForm, unit_cost: Number(e.target.value) })} className="w-full min-w-0 border border-line rounded-md px-3 py-2 text-sm" />
          </div>
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">Place order</button>
        </form>
      </Modal>
    </div>
  );
}

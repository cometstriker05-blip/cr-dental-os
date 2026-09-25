"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Minus, Package, Plus, Truck } from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/StatCard";
import StatusBadge from "@/components/StatusBadge";
import Segmented from "@/components/Segmented";
import Tabs from "@/components/Tabs";
import EmptyState from "@/components/EmptyState";
import Modal from "@/components/Modal";
import { RowsSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { formatDate, formatINR } from "@/lib/format";

type Tab = "items" | "orders" | "vendors";
const input = "w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink";
const CATEGORIES = ["Consumable", "Restorative", "Endodontic", "Prosthodontic", "Anaesthetic", "Instrument", "Medicine", "Other"];

function level(i: any): "out" | "low" | "ok" {
  if (i.quantity_on_hand <= 0) return "out";
  if (i.reorder_threshold && i.quantity_on_hand <= i.reorder_threshold) return "low";
  return "ok";
}

function InventoryInner() {
  const params = useSearchParams();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>(params.get("tab") === "orders" ? "orders" : "items");
  const [filter, setFilter] = useState<"all" | "low">("all");
  const [items, setItems] = useState<any[] | null>(null);
  const [vendors, setVendors] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);

  const [moving, setMoving] = useState<{ item: any; kind: "consume" | "receive" } | null>(null);
  const [moveQty, setMoveQty] = useState("1");
  const [moveNote, setMoveNote] = useState("");

  const [itemForm, setItemForm] = useState<any | null>(null);
  const [vendorForm, setVendorForm] = useState<any | null>(null);
  const [orderForm, setOrderForm] = useState<any | null>(null);
  const [receiveQty, setReceiveQty] = useState<Record<string, string>>({});

  async function load() {
    try {
      const [i, v, po] = await Promise.all([api.listInventoryItems(), api.listVendors(), api.listPurchaseOrders()]);
      setItems(i);
      setVendors(v);
      setOrders(po);
    } catch (e: any) {
      toast(e.message, "error");
      setItems([]);
    }
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const vendorName = (id?: string) => vendors.find((v) => v.id === id)?.name;
  const itemName = (id: string) => items?.find((i) => i.id === id)?.name || "Item";
  const stats = useMemo(() => {
    const list = items || [];
    return {
      value: list.reduce((s, i) => s + i.quantity_on_hand * (i.unit_cost || 0), 0),
      low: list.filter((i) => level(i) !== "ok").length,
      openOrders: orders.filter((o) => !["received", "cancelled"].includes(o.status)).length,
    };
  }, [items, orders]);
  const shown = (items || []).filter((i) => filter === "all" || level(i) !== "ok");

  async function recordMove(e: React.FormEvent) {
    e.preventDefault();
    if (!moving) return;
    const qty = Number(moveQty);
    if (!qty || qty <= 0) return;
    try {
      await api.recordStockMovement({ item_id: moving.item.id, movement_type: moving.kind, quantity: qty, notes: moveNote.trim() || null });
      toast(`${moving.item.name}: ${moving.kind === "consume" ? "−" : "+"}${qty} ${moving.item.unit}`, "success");
      setMoving(null);
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createInventoryItem({
        name: itemForm.name.trim(), category: itemForm.category, unit: itemForm.unit.trim() || "unit",
        quantity_on_hand: Number(itemForm.quantity_on_hand) || 0, reorder_threshold: Number(itemForm.reorder_threshold) || 0,
        unit_cost: Number(itemForm.unit_cost) || 0, vendor_id: itemForm.vendor_id || null,
      });
      toast(`${itemForm.name} added`, "success");
      setItemForm(null);
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function saveVendor(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createVendor({ ...vendorForm, name: vendorForm.name.trim() });
      toast("Vendor added", "success");
      setVendorForm(null);
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createPurchaseOrder({
        vendor_id: orderForm.vendor_id, notes: orderForm.notes || null,
        items: [{ item_id: orderForm.item_id, quantity_ordered: Number(orderForm.quantity_ordered), unit_cost: Number(orderForm.unit_cost) || 0 }],
      });
      toast("Order recorded", "success");
      setOrderForm(null);
      setTab("orders");
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function receive(po: any, line: any) {
    const qty = Number(receiveQty[line.id] || line.quantity_ordered - line.quantity_received);
    try {
      await api.receiveStock(po.id, { purchase_order_item_id: line.id, quantity_received: qty });
      toast(`Received ${qty} × ${itemName(line.item_id)}`, "success");
      setReceiveQty({ ...receiveQty, [line.id]: "" });
      load();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  function reorder(i: any) {
    setOrderForm({
      vendor_id: i.vendor_id || vendors[0]?.id || "", item_id: i.id,
      quantity_ordered: Math.max(1, Math.ceil((i.reorder_threshold || 1) * 2 - i.quantity_on_hand)), unit_cost: i.unit_cost || "", notes: "",
    });
  }

  return (
    <div>
      <PageHeader
        title="Inventory"
        actions={
          <>
            {tab === "items" && <Button onClick={() => setItemForm({ name: "", category: "Consumable", unit: "box", quantity_on_hand: "", reorder_threshold: "", unit_cost: "", vendor_id: "" })}><Plus size={16} /> Add item</Button>}
            {tab === "orders" && <Button disabled={!vendors.length || !items?.length} onClick={() => setOrderForm({ vendor_id: vendors[0]?.id || "", item_id: items?.[0]?.id || "", quantity_ordered: 1, unit_cost: "", notes: "" })}><Plus size={16} /> New order</Button>}
            {tab === "vendors" && <Button onClick={() => setVendorForm({ name: "", contact_person: "", phone: "", email: "" })}><Plus size={16} /> Add supplier</Button>}
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
        <StatCard label="Stock value" value={formatINR(stats.value)} sub={`${items?.length ?? 0} items`} />
        <StatCard label="Low or out of stock" value={String(stats.low)} sub={stats.low ? "Reorder soon" : "Everything is stocked"} tone={stats.low ? "warning" : undefined} />
        <StatCard label="Open orders" value={String(stats.openOrders)} sub="Awaiting delivery" />
      </div>

      <Tabs label="Inventory" value={tab} onChange={setTab} className="mb-5"
        tabs={[["items", "Items", items?.length ?? null], ["orders", "Orders", stats.openOrders || null], ["vendors", "Suppliers", vendors.length || null]]} />

      {tab === "items" && (
        <>
          <div className="mb-3">
            <Segmented size="sm" label="Filter" value={filter} onChange={setFilter} options={[["all", "All items"], ["low", `Low stock (${stats.low})`]]} />
          </div>
          <div className="border border-line rounded-xl bg-surface overflow-x-auto">
            {items === null ? <RowsSkeleton rows={5} /> : shown.length === 0 ? (
              <EmptyState icon={Package} title={filter === "low" ? "Nothing is running low" : "No items yet"}>
                {filter === "low" ? "Every item is above its reorder level." : "Add the materials you want to keep track of."}
              </EmptyState>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted border-b border-line bg-paper/50">
                    <th className="px-4 h-9 font-medium">Item</th>
                    <th className="px-3 h-9 font-medium text-right">On hand</th>
                    <th className="px-3 py-3 font-medium text-right hidden md:table-cell">Reorder at</th>
                    <th className="px-3 py-3 font-medium text-right hidden md:table-cell">Value</th>
                    <th className="px-5 py-3 font-medium text-right">Record</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((i) => {
                    const lv = level(i);
                    return (
                      <tr key={i.id}>
                        <td className="px-5 py-3">
                          <p className="text-ink font-medium">{i.name}</p>
                          <p className="text-xs text-muted">{[i.category, vendorName(i.vendor_id)].filter(Boolean).join(" · ")}</p>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <span className={`tabular-nums ${lv === "out" ? "text-danger" : lv === "low" ? "text-warning" : "text-ink"}`}>{i.quantity_on_hand}</span>
                          <span className="text-muted text-xs"> {i.unit}</span>
                          {lv !== "ok" && <p className={`text-[11px] ${lv === "out" ? "text-danger" : "text-warning"}`}>{lv === "out" ? "Out of stock" : "Running low"}</p>}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-muted hidden md:table-cell">{i.reorder_threshold || "–"}</td>
                        <td className="px-3 py-3 text-right tabular-nums hidden md:table-cell">{formatINR(i.quantity_on_hand * (i.unit_cost || 0))}</td>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="outline" aria-label={`Use ${i.name}`} onClick={() => { setMoving({ item: i, kind: "consume" }); setMoveQty("1"); setMoveNote(""); }}><Minus size={14} /> Use</Button>
                            <Button size="sm" variant="outline" aria-label={`Add ${i.name}`} onClick={() => { setMoving({ item: i, kind: "receive" }); setMoveQty("1"); setMoveNote(""); }}><Plus size={14} /> Add</Button>
                            {lv !== "ok" && vendors.length > 0 && <Button size="sm" variant="ghost" onClick={() => reorder(i)}><Truck size={14} /> Reorder</Button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {tab === "orders" && (
        <div className="border border-line rounded-xl bg-surface divide-y divide-line">
          {orders.length === 0 ? (
            <EmptyState icon={Truck} title="No orders yet">Record what you order from suppliers, then mark it received when it arrives, and stock updates itself.</EmptyState>
          ) : orders.map((po) => (
            <div key={po.id} className="px-5 py-4">
              <div className="flex items-center justify-between gap-3 mb-2">
                <div>
                  <p className="text-sm font-medium text-ink">{vendorName(po.vendor_id) || "Vendor"}</p>
                  <p className="text-xs text-muted">Ordered {formatDate(po.created_at)}{po.notes ? ` · ${po.notes}` : ""}</p>
                </div>
                <StatusBadge status={po.status} />
              </div>
              {po.items.map((line: any) => {
                const remaining = line.quantity_ordered - line.quantity_received;
                return (
                  <div key={line.id} className="flex flex-wrap items-center justify-between gap-3 py-2 border-t border-line text-sm">
                    <span className="text-ink">{itemName(line.item_id)} <span className="text-muted">· <span className="tabular-nums">{line.quantity_received}/{line.quantity_ordered}</span> received · {formatINR(line.unit_cost)} each</span></span>
                    {remaining > 0 && (
                      <div className="flex items-center gap-2">
                        <input type="number" min={1} max={remaining} aria-label="Quantity received" placeholder={String(remaining)}
                          value={receiveQty[line.id] || ""} onChange={(e) => setReceiveQty({ ...receiveQty, [line.id]: e.target.value })}
                          className="w-20 border border-line rounded-md px-2 py-1.5 text-sm bg-surface text-ink tabular-nums" />
                        <Button size="sm" onClick={() => receive(po, line)}>Mark received</Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {tab === "vendors" && (
        <div className="border border-line rounded-xl bg-surface divide-y divide-line">
          {vendors.length === 0 ? (
            <EmptyState icon={Truck} title="No suppliers yet">Add your dental suppliers so you can order from them.</EmptyState>
          ) : vendors.map((v) => (
            <div key={v.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <p className="text-ink font-medium">{v.name}</p>
                <p className="text-xs text-muted">{[v.contact_person, v.phone, v.email].filter(Boolean).join(" · ") || "No contact details"}</p>
              </div>
              {v.phone && <Button asChild size="sm" variant="ghost"><a href={`tel:${v.phone}`}>Call</a></Button>}
            </div>
          ))}
        </div>
      )}

      <Modal open={!!moving} onClose={() => setMoving(null)} title={moving ? `${moving.kind === "consume" ? "Use" : "Add"} ${moving.item.name}` : ""}>
        {moving && (
          <form onSubmit={recordMove} className="space-y-4">
            <p className="text-sm text-muted">On hand now: <span className="tabular-nums text-ink">{moving.item.quantity_on_hand} {moving.item.unit}</span></p>
            <div>
              <Label htmlFor="mv-qty">{moving.kind === "consume" ? "Quantity used" : "Quantity added"}</Label>
              <input id="mv-qty" type="number" min={0.01} step="any" autoFocus required value={moveQty} onChange={(e) => setMoveQty(e.target.value)} className={`${input} tabular-nums`} />
            </div>
            <div>
              <Label htmlFor="mv-note">Note (optional)</Label>
              <input id="mv-note" placeholder={moving.kind === "consume" ? "e.g. used for RCT, Dr. Anitha" : "e.g. bought locally"} value={moveNote} onChange={(e) => setMoveNote(e.target.value)} className={input} />
            </div>
            <Button type="submit" className="w-full">{moving.kind === "consume" ? "Record use" : "Add to stock"}</Button>
          </form>
        )}
      </Modal>

      <Modal open={!!itemForm} onClose={() => setItemForm(null)} title="Add item">
        {itemForm && (
          <form onSubmit={saveItem} className="space-y-3">
            <div><Label htmlFor="it-name">Name</Label><input id="it-name" required autoFocus placeholder="e.g. Composite resin A2" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className={input} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="it-cat">Category</Label>
                <select id="it-cat" value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} className={input}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select></div>
              <div><Label htmlFor="it-unit">Unit</Label><input id="it-unit" placeholder="box, syringe, pack" value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} className={input} /></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><Label htmlFor="it-qty">On hand</Label><input id="it-qty" type="number" min={0} step="any" value={itemForm.quantity_on_hand} onChange={(e) => setItemForm({ ...itemForm, quantity_on_hand: e.target.value })} className={`${input} tabular-nums`} /></div>
              <div><Label htmlFor="it-re">Reorder at</Label><input id="it-re" type="number" min={0} step="any" value={itemForm.reorder_threshold} onChange={(e) => setItemForm({ ...itemForm, reorder_threshold: e.target.value })} className={`${input} tabular-nums`} /></div>
              <div><Label htmlFor="it-cost">Cost (₹)</Label><input id="it-cost" type="number" min={0} step="0.01" value={itemForm.unit_cost} onChange={(e) => setItemForm({ ...itemForm, unit_cost: e.target.value })} className={`${input} tabular-nums`} /></div>
            </div>
            <div><Label htmlFor="it-v">Usual vendor</Label>
              <select id="it-v" value={itemForm.vendor_id} onChange={(e) => setItemForm({ ...itemForm, vendor_id: e.target.value })} className={input}>
                <option value="">None</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select></div>
            <Button type="submit" className="w-full">Save item</Button>
          </form>
        )}
      </Modal>

      <Modal open={!!vendorForm} onClose={() => setVendorForm(null)} title="Add supplier">
        {vendorForm && (
          <form onSubmit={saveVendor} className="space-y-3">
            <div><Label htmlFor="vd-name">Name</Label><input id="vd-name" required autoFocus value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} className={input} /></div>
            <div><Label htmlFor="vd-person">Contact person</Label><input id="vd-person" value={vendorForm.contact_person} onChange={(e) => setVendorForm({ ...vendorForm, contact_person: e.target.value })} className={input} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="vd-phone">Phone</Label><input id="vd-phone" inputMode="tel" value={vendorForm.phone} onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })} className={input} /></div>
              <div><Label htmlFor="vd-email">Email</Label><input id="vd-email" type="email" value={vendorForm.email} onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })} className={input} /></div>
            </div>
            <Button type="submit" className="w-full">Save vendor</Button>
          </form>
        )}
      </Modal>

      <Modal open={!!orderForm} onClose={() => setOrderForm(null)} title="Record an order">
        {orderForm && (
          <form onSubmit={placeOrder} className="space-y-3">
            <div><Label htmlFor="po-v">Vendor</Label>
              <select id="po-v" required value={orderForm.vendor_id} onChange={(e) => setOrderForm({ ...orderForm, vendor_id: e.target.value })} className={input}>
                <option value="">Select vendor</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select></div>
            <div><Label htmlFor="po-i">Item</Label>
              <select id="po-i" required value={orderForm.item_id} onChange={(e) => setOrderForm({ ...orderForm, item_id: e.target.value })} className={input}>
                {(items || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="po-q">Quantity</Label><input id="po-q" type="number" min={1} required value={orderForm.quantity_ordered} onChange={(e) => setOrderForm({ ...orderForm, quantity_ordered: e.target.value })} className={`${input} tabular-nums`} /></div>
              <div><Label htmlFor="po-c">Cost each (₹)</Label><input id="po-c" type="number" min={0} step="0.01" value={orderForm.unit_cost} onChange={(e) => setOrderForm({ ...orderForm, unit_cost: e.target.value })} className={`${input} tabular-nums`} /></div>
            </div>
            <div><Label htmlFor="po-n">Note</Label><input id="po-n" value={orderForm.notes} onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })} className={input} /></div>
            <Button type="submit" className="w-full">Record order</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default function InventoryPage() {
  return (
    <Suspense>
      <InventoryInner />
    </Suspense>
  );
}

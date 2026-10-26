"use client";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";

import { Building2, Plus, Search } from "lucide-react";
import { formatDate, formatINR } from "@/lib/format";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import SlideOver from "@/components/SlideOver";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

type Branch = {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  is_active: boolean;
  is_headquarters?: boolean;
  created_at?: string | null;
  stats?: BranchStats;
};
type BranchStats = {
  patients: number;
  staff: number;
  doctors: number;
  chairs: number;
  revenue_collected: number;
  outstanding: number;
};
type Overview = {
  total_branches: number;
  active_branches: number;
  assigned_patients: number;
  unassigned_patients: number;
  total_chairs: number;
  total_staff: number;
};

const money = (n: number) => formatINR(n || 0);

export default function BranchesPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [detail, setDetail] = useState<Branch | null>(null);
  const [form, setForm] = useState({ name: "", address: "", phone: "" });
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  async function loadAll() {
    setLoading(true);
    try {
      const [list, ov] = await Promise.all([
        api.listBranches(true),
        api.branchesOverview().catch(() => null),
      ]);
      setBranches(list);
      setOverview(ov);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openCreate() {
    setEditing(null);
    setForm({ name: "", address: "", phone: "" });
    setShowForm(true);
  }
  function openEdit(b: Branch) {
    setEditing(b);
    setForm({ name: b.name, address: b.address || "", phone: b.phone || "" });
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.updateBranch(editing.id, form);
        toast("Branch updated", "success");
      } else {
        await api.createBranch(form);
        toast("Branch created", "success");
      }
      setShowForm(false);
      setDetail(null);
      await loadAll();
    } catch (e: any) {
      toast(e.message || "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  async function toggle(b: Branch) {
    try {
      await api.toggleBranch(b.id);
      toast(b.is_active ? "Branch deactivated" : "Branch activated", "success");
      await loadAll();
      setDetail(null);
    } catch (e: any) {
      toast(e.message || "Action failed", "error");
    }
  }

  async function setHQ(b: Branch) {
    try {
      await api.setBranchHeadquarters(b.id);
      toast(`${b.name} set as headquarters`, "success");
      await loadAll();
      setDetail(null);
    } catch (e: any) {
      toast(e.message || "Action failed", "error");
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branches
      .filter((b) => (showInactive ? true : b.is_active))
      .filter((b) => !q || b.name.toLowerCase().includes(q) || (b.address || "").toLowerCase().includes(q));
  }, [branches, search, showInactive]);

  return (
    <div>
      <PageHeader
        title="Branches"
        actions={<Button onClick={openCreate}><Plus size={16} /> Add branch</Button>}
      />

      {overview && overview.total_branches > 0 && (
        <p className="text-[13px] text-muted mb-4">
          <span className="text-ink font-medium tabular-nums">{overview.active_branches}</span> active of {overview.total_branches}
          {" · "}<span className="text-ink font-medium tabular-nums">{overview.total_chairs}</span> chairs
          {overview.unassigned_patients > 0 && <>{" · "}<span className="text-warning font-medium tabular-nums">{overview.unassigned_patients}</span> patients not assigned to a branch</>}
        </p>
      )}

      {branches.length > 3 && (
        <div className="flex items-center gap-3 mb-4 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
            <label htmlFor="branch-search" className="sr-only">Search branches</label>
            <input id="branch-search" placeholder="Search by name or address" value={search} onChange={(e) => setSearch(e.target.value)}
              className="w-full border rounded-md pl-8 pr-3 h-8 text-[13px] bg-surface text-ink" />
          </div>
          <label className="flex items-center gap-2 text-[13px] text-muted cursor-pointer select-none">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            Show inactive
          </label>
        </div>
      )}

      {error && <p className="text-sm text-danger mb-4" role="alert">{error}</p>}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-line rounded-xl bg-surface">
          <EmptyState icon={Building2} title={search ? "No branches match your search" : "No branches yet"}
            action={!search && <Button size="sm" onClick={openCreate}><Plus size={15} /> Add a branch</Button>}>
            Add each clinic location, such as Anna Nagar and Velachery, to see its chairs, patients and collections separately.
          </EmptyState>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((b) => (
            <div key={b.id} className={`border border-line rounded-xl bg-surface ${b.is_active ? "" : "opacity-70"}`}>
              <div className="px-4 pt-4 pb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink flex items-center gap-2">
                    <span className="truncate">{b.name}</span>
                    {b.is_headquarters && <Badge className="bg-ink/[0.06] text-ink/70">Main clinic</Badge>}
                    {!b.is_active && <Badge className="bg-ink/[0.05] text-muted">Inactive</Badge>}
                  </p>
                  <p className="text-[13px] text-muted truncate mt-0.5">{[b.address || "No address yet", b.phone].filter(Boolean).join(" · ")}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setDetail(b)}>Manage</Button>
              </div>
              <dl className="grid grid-cols-5 border-t border-line divide-x divide-line text-center">
                {[
                  ["Patients", String(b.stats?.patients ?? 0)],
                  ["Doctors", String(b.stats?.doctors ?? 0)],
                  ["Chairs", String(b.stats?.chairs ?? 0)],
                  ["Collected", money(b.stats?.revenue_collected ?? 0)],
                  ["Due", money(b.stats?.outstanding ?? 0)],
                ].map(([label, value]) => (
                  <div key={label} className="py-2.5 px-1 min-w-0">
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd className={`text-sm font-medium tabular-nums truncate ${label === "Due" && value !== "₹0" ? "text-warning" : "text-ink"}`}>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit modal */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? "Edit branch" : "New branch"}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="bf-name">Branch name</Label>
            <input id="bf-name" required autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Velachery"
              className="w-full border rounded-md px-3 h-9 text-sm bg-surface text-ink" />
          </div>
          <div>
            <Label htmlFor="bf-address">Address</Label>
            <input id="bf-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Street, area, city"
              className="w-full border rounded-md px-3 h-9 text-sm bg-surface text-ink" />
          </div>
          <div>
            <Label htmlFor="bf-phone">Phone</Label>
            <input id="bf-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="Front-desk number"
              className="w-full border rounded-md px-3 h-9 text-sm bg-surface text-ink" />
          </div>
          <Button type="submit" className="w-full" disabled={!form.name.trim() || saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Add branch"}
          </Button>
        </form>
      </Modal>

      {/* Detail slide-over */}
      <SlideOver
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.name || "Branch"}
        footer={
          detail && (
            <>
              {!detail.is_headquarters && detail.is_active && (
                <Button variant="outline" className="flex-1" onClick={() => setHQ(detail)}>Make main clinic</Button>
              )}
              <Button variant="outline" className="flex-1" onClick={() => openEdit(detail)}>Edit</Button>
              <Button variant={detail.is_active ? "destructive" : "outline"} className="flex-1" onClick={() => toggle(detail)}>
                {detail.is_active ? "Deactivate" : "Activate"}
              </Button>
            </>
          )
        }
      >
        {detail && (
          <div className="space-y-6 text-sm">
            <dl className="grid grid-cols-[7rem_1fr] gap-y-2.5">
              <dt className="text-muted">Status</dt><dd className="text-ink">{detail.is_active ? "Active" : "Inactive"}{detail.is_headquarters ? " · Main clinic" : ""}</dd>
              <dt className="text-muted">Address</dt><dd className={detail.address ? "text-ink" : "text-faint"}>{detail.address || "Not set"}</dd>
              <dt className="text-muted">Phone</dt><dd className={detail.phone ? "text-ink" : "text-faint"}>{detail.phone || "Not set"}</dd>
              {detail.created_at && <><dt className="text-muted">Added</dt><dd className="text-ink">{formatDate(detail.created_at)}</dd></>}
            </dl>
            <div>
              <p className="text-xs font-medium text-muted mb-2">Team and capacity</p>
              <dl className="grid grid-cols-4 border border-line rounded-lg divide-x divide-line text-center">
                {[["Patients", detail.stats?.patients], ["Staff", detail.stats?.staff], ["Doctors", detail.stats?.doctors], ["Chairs", detail.stats?.chairs]].map(([l, v]) => (
                  <div key={l as string} className="py-2.5"><dt className="text-xs text-muted">{l}</dt><dd className="font-medium tabular-nums text-ink">{String(v ?? 0)}</dd></div>
                ))}
              </dl>
            </div>
            <div>
              <p className="text-xs font-medium text-muted mb-2">Money</p>
              <dl className="border border-line rounded-lg divide-y divide-line">
                <div className="flex justify-between px-3 py-2.5"><dt className="text-muted">Collected</dt><dd className="font-medium tabular-nums text-ink">{money(detail.stats?.revenue_collected ?? 0)}</dd></div>
                <div className="flex justify-between px-3 py-2.5"><dt className="text-muted">Outstanding</dt><dd className="font-medium tabular-nums text-warning">{money(detail.stats?.outstanding ?? 0)}</dd></div>
              </dl>
            </div>
          </div>
        )}
      </SlideOver>
    </div>
  );
}

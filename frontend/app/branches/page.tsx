"use client";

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

const money = (n: number) => `₹${(n || 0).toLocaleString()}`;
const initials = (name: string) =>
  name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

function KpiTile({ label, value, tone = "primary" }: { label: string; value: string; tone?: string }) {
  const bar: Record<string, string> = {
    primary: "bg-primary", clinical: "bg-clinical", accent: "bg-accent", warning: "bg-warning",
  };
  return (
    <div className="relative overflow-hidden border border-line rounded-xl bg-surface shadow-card px-4 py-3">
      <span className={`absolute left-0 top-0 bottom-0 w-1 ${bar[tone]}`} />
      <p className="text-[11px] uppercase tracking-wide text-muted font-medium">{label}</p>
      <p className="text-2xl font-serif font-semibold text-ink">{value}</p>
    </div>
  );
}

function StatPill({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-paper px-2.5 py-1.5">
      <span aria-hidden="true">{icon}</span>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-ink">{value}</p>
        <p className="text-[10px] text-muted">{label}</p>
      </div>
    </div>
  );
}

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
      <div className="flex items-start justify-between mb-6 gap-4 flex-wrap">
        <div>
          <h2 className="text-4xl md:text-5xl font-serif font-semibold text-ink tracking-tight leading-[1.05]">Branches</h2>
          <p className="text-sm text-muted mt-2">Manage your clinic locations, capacity and performance.</p>
        </div>
        <button
          onClick={openCreate}
          className="btn-glow bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150"
        >
          + New branch
        </button>
      </div>

      {/* Overview KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {loading || !overview ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)
        ) : (
          <>
            <KpiTile label="Active branches" value={`${overview.active_branches}/${overview.total_branches}`} tone="primary" />
            <KpiTile label="Patients assigned" value={String(overview.assigned_patients)} tone="clinical" />
            <KpiTile label="Total chairs" value={String(overview.total_chairs)} tone="accent" />
            <KpiTile label="Unassigned patients" value={String(overview.unassigned_patients)} tone="warning" />
          </>
        )}
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
          </span>
          <label htmlFor="branch-search" className="sr-only">Search branches</label>
          <input
            id="branch-search"
            placeholder="Search by name or address…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full border border-line rounded-lg pl-9 pr-4 py-2.5 text-sm bg-surface shadow-card focus:outline-none focus:ring-2 focus:ring-clinical/30"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted cursor-pointer select-none border border-line rounded-lg px-3 py-2.5 bg-surface">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="accent-primary"
          />
          Show inactive
        </label>
      </div>

      {error && <p className="text-sm text-danger mb-4 bg-danger/10 border border-danger/20 px-3 py-2 rounded-lg" role="alert">{error}</p>}

      {/* Branch cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-52 rounded-xl" />)}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-dashed border-line rounded-xl bg-surface px-6 py-14 text-center">
          <p className="text-4xl mb-2">🏥</p>
          <p className="text-sm text-ink font-medium">{search ? "No branches match your search." : "No branches yet."}</p>
          <p className="text-xs text-muted mt-1 mb-4">Add your first clinic location to start tracking capacity and revenue per site.</p>
          <button onClick={openCreate} className="text-sm text-clinical hover:underline">+ New branch</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((b) => (
            <div
              key={b.id}
              className={`group border rounded-xl bg-surface shadow-card p-5 transition-all hover:shadow-panel ${
                b.is_active ? "border-line" : "border-line opacity-70"
              }`}
            >
              <div className="flex items-start gap-3 mb-4">
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-serif font-semibold text-sm shrink-0 ${
                  b.is_active ? "bg-clinical/10 text-clinical" : "bg-muted/10 text-muted"
                }`}>
                  {initials(b.name)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-medium text-ink truncate">{b.name}</p>
                    {b.is_headquarters && (
                      <span className="text-[10px] font-bold text-clinical bg-clinical/10 border border-clinical/30 px-1.5 py-0.5 rounded-full shrink-0">HQ</span>
                    )}
                    <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
                      b.is_active ? "bg-success/10 text-success" : "bg-muted/15 text-muted"
                    }`}>
                      {b.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <p className="text-xs text-muted truncate mt-0.5">{b.address || "No address on file"}</p>
                  {b.phone && <p className="text-xs text-muted">📞 {b.phone}</p>}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 mb-4">
                <StatPill icon="👤" label="Patients" value={String(b.stats?.patients ?? 0)} />
                <StatPill icon="🩺" label="Doctors" value={String(b.stats?.doctors ?? 0)} />
                <StatPill icon="🪑" label="Chairs" value={String(b.stats?.chairs ?? 0)} />
              </div>
              <div className="flex items-center justify-between text-xs mb-4 px-1">
                <span className="text-muted">Collected <span className="text-clinical font-semibold">{money(b.stats?.revenue_collected ?? 0)}</span></span>
                <span className="text-muted">Outstanding <span className="text-warning font-semibold">{money(b.stats?.outstanding ?? 0)}</span></span>
              </div>

              <div className="flex gap-2">
                <button onClick={() => setDetail(b)} className="flex-1 text-sm border border-line rounded-lg py-2 text-ink hover:bg-paper transition-colors">
                  Manage
                </button>
                <button onClick={() => openEdit(b)} className="text-sm border border-line rounded-lg px-3 py-2 text-ink hover:bg-paper transition-colors" aria-label={`Edit ${b.name}`}>
                  Edit
                </button>
                <button
                  onClick={() => toggle(b)}
                  className={`text-sm rounded-lg px-3 py-2 transition-colors border ${
                    b.is_active
                      ? "border-danger/30 text-danger hover:bg-danger/5"
                      : "border-success/30 text-success hover:bg-success/5"
                  }`}
                >
                  {b.is_active ? "Deactivate" : "Activate"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit modal */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? "Edit branch" : "New branch"}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="bf-name" className="block text-xs font-medium text-ink mb-1">Branch name <span className="text-danger">*</span></label>
            <input id="bf-name" required autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Andheri West Clinic"
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-clinical/30" />
          </div>
          <div>
            <label htmlFor="bf-address" className="block text-xs font-medium text-ink mb-1">Address</label>
            <input id="bf-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Street, area, city"
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-clinical/30" />
          </div>
          <div>
            <label htmlFor="bf-phone" className="block text-xs font-medium text-ink mb-1">Phone</label>
            <input id="bf-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="Front-desk number"
              className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-clinical/30" />
          </div>
          <button type="submit" disabled={!form.name.trim() || saving}
            className="w-full bg-primary text-white text-sm font-semibold py-2.5 rounded-md hover:bg-primaryDark transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            {saving ? "Saving…" : editing ? "Save changes" : "Create branch"}
          </button>
        </form>
      </Modal>

      {/* Detail slide-over */}
      <SlideOver
        open={!!detail}
        onClose={() => setDetail(null)}
        title="Branch details"
        footer={
          detail && (
            <>
              {!detail.is_headquarters && detail.is_active && (
                <button onClick={() => setHQ(detail)} className="flex-1 border border-clinical/30 text-clinical rounded-md py-2 text-sm hover:bg-clinical/5">
                  Set as HQ
                </button>
              )}
              <button onClick={() => { openEdit(detail); }} className="flex-1 border border-line rounded-md py-2 text-sm text-ink hover:bg-paper">Edit</button>
              <button onClick={() => toggle(detail)}
                className={`flex-1 rounded-md py-2 text-sm border ${detail.is_active ? "border-danger/30 text-danger hover:bg-danger/5" : "border-success/30 text-success hover:bg-success/5"}`}>
                {detail.is_active ? "Deactivate" : "Activate"}
              </button>
            </>
          )
        }
      >
        {detail && (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-clinical/10 flex items-center justify-center text-clinical font-serif font-semibold">
                {initials(detail.name)}
              </div>
              <div>
                <p className="font-medium text-ink">{detail.name}</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${detail.is_active ? "bg-success/10 text-success" : "bg-muted/15 text-muted"}`}>
                    {detail.is_active ? "Active" : "Inactive"}
                  </span>
                  {detail.is_headquarters && (
                    <span className="text-[10px] font-bold text-clinical bg-clinical/10 border border-clinical/30 px-1.5 py-0.5 rounded-full">HQ</span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><p className="text-xs text-muted uppercase">Address</p><p className="text-ink">{detail.address || "—"}</p></div>
              <div><p className="text-xs text-muted uppercase">Phone</p><p className="text-ink">{detail.phone || "—"}</p></div>
              {detail.created_at && (
                <div><p className="text-xs text-muted uppercase">Created</p><p className="text-ink">{new Date(detail.created_at).toLocaleDateString()}</p></div>
              )}
            </div>

            <div>
              <p className="text-xs text-muted uppercase mb-2">Capacity & team</p>
              <div className="grid grid-cols-2 gap-2">
                <StatPill icon="👤" label="Patients" value={String(detail.stats?.patients ?? 0)} />
                <StatPill icon="🧑‍⚕️" label="Staff" value={String(detail.stats?.staff ?? 0)} />
                <StatPill icon="🩺" label="Doctors" value={String(detail.stats?.doctors ?? 0)} />
                <StatPill icon="🪑" label="Chairs" value={String(detail.stats?.chairs ?? 0)} />
              </div>
            </div>

            <div>
              <p className="text-xs text-muted uppercase mb-2">Finance</p>
              <div className="rounded-lg border border-line divide-y divide-line">
                <div className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-muted">Revenue collected</span>
                  <span className="text-clinical font-semibold">{money(detail.stats?.revenue_collected ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-muted">Outstanding</span>
                  <span className="text-warning font-semibold">{money(detail.stats?.outstanding ?? 0)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </SlideOver>
    </div>
  );
}

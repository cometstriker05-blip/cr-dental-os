"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";
import { useToast } from "@/components/Toast";

export default function CrmPage() {
  const { toast } = useToast();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [tab, setTab] = useState<"campaigns" | "referrals">("campaigns");
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [showReferralForm, setShowReferralForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [campaignForm, setCampaignForm] = useState({ name: "", target_criteria: "", patient_ids: [] as string[] });
  const [referralForm, setReferralForm] = useState({ referred_name: "", referred_phone: "" });
  const [triggerResult, setTriggerResult] = useState<Record<string, string>>({});

  async function loadAll() {
    try {
      const [c, r, p] = await Promise.all([api.listCampaigns(), api.listReferrals(), api.listPatients()]);
      setCampaigns(c);
      setReferrals(r);
      setPatients(p);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => { loadAll(); }, []);

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createCampaign(campaignForm);
      setShowCampaignForm(false);
      setCampaignForm({ name: "", target_criteria: "", patient_ids: [] });
      toast("Recall campaign created", "success");
      loadAll();
    } catch (err: any) {
      setError(err.message);
      toast(err.message || "Could not create campaign", "error");
    }
  }

  async function handleCreateReferral(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createReferral(referralForm);
      setShowReferralForm(false);
      setReferralForm({ referred_name: "", referred_phone: "" });
      toast("Referral added", "success");
      loadAll();
    } catch (err: any) {
      setError(err.message);
      toast(err.message || "Could not add referral", "error");
    }
  }

  async function handleActivate(id: string) {
    try {
      await api.activateCampaign(id);
      toast("Campaign activated", "success");
      loadAll();
    } catch (err: any) {
      setError(err.message);
      toast(err.message || "Could not activate campaign", "error");
    }
  }

  async function handleTriggerCalls(id: string) {
    try {
      const result = await api.triggerCampaignCalls(id);
      setTriggerResult((r) => ({ ...r, [id]: `${result.queued} call(s) queued` }));
    } catch (err: any) {
      setTriggerResult((r) => ({ ...r, [id]: err.message }));
    }
  }

  function togglePatient(id: string) {
    setCampaignForm((f) => ({
      ...f,
      patient_ids: f.patient_ids.includes(id) ? f.patient_ids.filter((p) => p !== id) : [...f.patient_ids, id],
    }));
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Recall & Referrals</h2>
        <button
          onClick={() => (tab === "campaigns" ? setShowCampaignForm(true) : setShowReferralForm(true))}
          className="bg-primary text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-card hover:bg-primaryDark hover:shadow-lg hover:-translate-y-px transition-all duration-150"
        >
          + New {tab === "campaigns" ? "campaign" : "referral"}
        </button>
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      <div className="flex gap-6 border-b border-line mb-4">
        <button onClick={() => setTab("campaigns")} className={`text-sm pb-3 border-b-2 ${tab === "campaigns" ? "border-primary text-primary font-medium" : "border-transparent text-muted"}`}>Recall Campaigns</button>
        <button onClick={() => setTab("referrals")} className={`text-sm pb-3 border-b-2 ${tab === "referrals" ? "border-primary text-primary font-medium" : "border-transparent text-muted"}`}>Referrals</button>
      </div>

      {tab === "campaigns" ? (
        <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
          {campaigns.length === 0 && <p className="px-5 py-4 text-sm text-muted">No campaigns yet.</p>}
          {campaigns.map((c) => (
            <div key={c.id} className="px-5 py-3.5 flex items-center justify-between text-sm">
              <div>
                <p className="text-ink font-medium">{c.name}</p>
                <p className="text-muted text-xs">{c.target_criteria || "No criteria set"}</p>
                {triggerResult[c.id] && <p className="text-xs text-clinical mt-1">{triggerResult[c.id]}</p>}
              </div>
              <div className="flex items-center gap-3">
                {c.status === "draft" && (
                  <button onClick={() => handleActivate(c.id)} className="text-xs text-primary hover:underline">
                    Activate
                  </button>
                )}
                {c.status === "active" && (
                  <button onClick={() => handleTriggerCalls(c.id)} className="text-xs text-primary hover:underline">
                    Trigger calls
                  </button>
                )}
                <StatusBadge status={c.status} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
          {referrals.length === 0 && <p className="px-5 py-4 text-sm text-muted">No referrals yet.</p>}
          {referrals.map((r) => (
            <div key={r.id} className="px-5 py-3.5 flex items-center justify-between text-sm">
              <div>
                <p className="text-ink font-medium">{r.referred_name}</p>
                <p className="text-muted text-xs">{r.referred_phone}</p>
              </div>
              <span className={`text-xs ${r.converted ? "text-success" : "text-muted"}`}>
                {r.converted ? "Converted" : "Pending"}
              </span>
            </div>
          ))}
        </div>
      )}

      <Modal open={showCampaignForm} onClose={() => setShowCampaignForm(false)} title="New recall campaign">
        <form onSubmit={handleCreateCampaign} className="space-y-3">
          <input required placeholder="Campaign name" value={campaignForm.name} onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <input placeholder="Target criteria (e.g. no visit in 6 months)" value={campaignForm.target_criteria} onChange={(e) => setCampaignForm({ ...campaignForm, target_criteria: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <div>
            <p className="text-xs text-muted mb-2">Select target patients</p>
            <div className="max-h-40 overflow-y-auto border border-line rounded-md">
              {patients.map((p) => (
                <label key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-paper cursor-pointer">
                  <input type="checkbox" checked={campaignForm.patient_ids.includes(p.id)} onChange={() => togglePatient(p.id)} />
                  {p.full_name}
                </label>
              ))}
            </div>
          </div>
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">Create campaign</button>
        </form>
      </Modal>

      <Modal open={showReferralForm} onClose={() => setShowReferralForm(false)} title="New referral">
        <form onSubmit={handleCreateReferral} className="space-y-3">
          <input required placeholder="Referred person's name" value={referralForm.referred_name} onChange={(e) => setReferralForm({ ...referralForm, referred_name: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <input placeholder="Phone number" value={referralForm.referred_phone} onChange={(e) => setReferralForm({ ...referralForm, referred_phone: e.target.value })} className="w-full border border-line rounded-md px-3 py-2 text-sm" />
          <button type="submit" className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark">Save referral</button>
        </form>
      </Modal>
    </div>
  );
}

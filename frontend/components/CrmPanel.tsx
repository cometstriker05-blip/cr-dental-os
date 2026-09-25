"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus } from "lucide-react";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/Modal";
import PatientPicker, { type PickedPatient } from "@/components/PatientPicker";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/Toast";
import { AI_ENABLED } from "@/lib/config";
import { formatDate, phoneForLinks } from "@/lib/format";

const input = "w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink";

export default function CrmPanel({ tab, createKey = 0 }: { tab: "campaigns" | "referrals"; createKey?: number }) {
  const router = useRouter();
  const { toast } = useToast();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [showReferralForm, setShowReferralForm] = useState(false);

  const [campaignForm, setCampaignForm] = useState({ name: "", due_months: "6" });
  const [picked, setPicked] = useState<PickedPatient[]>([]);
  const [referrer, setReferrer] = useState<PickedPatient | null>(null);
  const [referralForm, setReferralForm] = useState({ referred_name: "", referred_phone: "" });

  async function loadAll() {
    try {
      const [c, r] = await Promise.all([api.listCampaigns(), api.listReferrals()]);
      setCampaigns(c);
      setReferrals(r);
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  useEffect(() => { loadAll(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    try {
      const c = await api.createCampaign({
        name: campaignForm.name,
        due_months: campaignForm.due_months ? Number(campaignForm.due_months) : null,
        patient_ids: picked.map((p) => p.id),
      });
      setShowCampaignForm(false);
      toast(`Campaign created for ${c.target_count} patient${c.target_count === 1 ? "" : "s"}`, "success");
      loadAll();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function handleCreateReferral(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createReferral({ ...referralForm, referring_patient_id: referrer?.id || null });
      setShowReferralForm(false);
      toast("Referral recorded", "success");
      loadAll();
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  // The page header's "New …" button bumps createKey to open the matching form.
  useEffect(() => {
    if (!createKey) return;
    if (tab === "campaigns") { setCampaignForm({ name: "", due_months: "6" }); setPicked([]); setShowCampaignForm(true); }
    else { setReferrer(null); setReferralForm({ referred_name: "", referred_phone: "" }); setShowReferralForm(true); }
  }, [createKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleRegister(r: any) {
    try {
      const row = await api.convertReferral(r.id);
      toast(`${r.referred_name} registered as a patient`, "success");
      router.push(`/patients/${row.converted_patient_id}`);
    } catch (err: any) {
      toast(err.message, "error");
    }
  }

  async function handleActivate(id: string) {
    try { await api.activateCampaign(id); toast("Campaign activated", "success"); loadAll(); }
    catch (err: any) { toast(err.message, "error"); }
  }

  async function handleTriggerCalls(id: string) {
    try { const r = await api.triggerCampaignCalls(id); toast(`${r.queued} call(s) queued`, "success"); }
    catch (err: any) { toast(err.message, "error"); }
  }

  return (
    <div>
      {tab === "campaigns" ? (
        <div className="border border-line rounded-xl bg-surface divide-y divide-line">
          {campaigns.length === 0 && (
            <p className="px-5 py-10 text-sm text-muted text-center">
              No campaigns yet. A campaign groups patients due for a check-up so you can work through them together.
            </p>
          )}
          {campaigns.map((c) => (
            <div key={c.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <p className="text-ink font-medium">{c.name}</p>
                <p className="text-muted text-[13px]">
                  {c.target_count} patient{c.target_count === 1 ? "" : "s"} · {c.contacted_count} contacted
                  {c.target_criteria ? ` · ${c.target_criteria}` : ""} · {formatDate(c.created_at)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {c.status === "draft" && <Button size="sm" variant="outline" onClick={() => handleActivate(c.id)}>Activate</Button>}
                {c.status === "active" && AI_ENABLED && <Button size="sm" variant="outline" onClick={() => handleTriggerCalls(c.id)}>Start AI calls</Button>}
                <StatusBadge status={c.status} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="border border-line rounded-xl bg-surface divide-y divide-line">
          {referrals.length === 0 && <p className="px-5 py-12 text-sm text-muted text-center">No referrals yet. When a patient sends a friend or relative, note it here and register them when they call.</p>}
          {referrals.map((r) => (
            <div key={r.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <p className="text-ink font-medium">{r.referred_name}</p>
                <p className="text-muted text-[13px]">
                  {[r.referred_phone, r.referring_patient_name ? `referred by ${r.referring_patient_name}` : null, formatDate(r.created_at)].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {r.referred_phone && !r.converted && (
                  <Button asChild size="sm" variant="ghost"><a href={`tel:+${phoneForLinks(r.referred_phone)}`}>Call</a></Button>
                )}
                {r.converted ? (
                  r.converted_patient_id
                    ? <Button asChild size="sm" variant="ghost"><Link href={`/patients/${r.converted_patient_id}`}>Open patient</Link></Button>
                    : <span className="text-[13px] text-success">Joined</span>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => handleRegister(r)} disabled={!r.referred_phone}
                    title={r.referred_phone ? "Register them as a patient" : "Add a phone number to register them"}>
                    Register as patient
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={showCampaignForm} onClose={() => setShowCampaignForm(false)} title="New recall campaign">
        <form onSubmit={handleCreateCampaign} className="space-y-4">
          <div>
            <Label htmlFor="cf-name">Campaign name</Label>
            <input id="cf-name" required autoFocus placeholder="e.g. October check-up reminders" value={campaignForm.name}
              onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })} className={input} />
          </div>
          <div>
            <Label htmlFor="cf-due">Include everyone not seen in</Label>
            <select id="cf-due" value={campaignForm.due_months} onChange={(e) => setCampaignForm({ ...campaignForm, due_months: e.target.value })} className={input}>
              <option value="">Hand-pick patients only</option>
              {[3, 6, 9, 12, 18, 24].map((m) => <option key={m} value={m}>{m} months</option>)}
            </select>
            <p className="text-xs text-muted mt-1">Only patients with no upcoming appointment are included.</p>
          </div>
          <div>
            <Label>Add specific patients (optional)</Label>
            <PatientPicker value={null} allowCreate={false}
              onChange={(p) => p && !picked.some((x) => x.id === p.id) && setPicked([...picked, p])} />
            {picked.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {picked.map((p) => (
                  <span key={p.id} className="text-xs bg-clinical/10 text-clinical rounded-full px-2.5 py-1">
                    {p.full_name}
                    <button type="button" aria-label={`Remove ${p.full_name}`} className="ml-1.5" onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}>×</button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={!campaignForm.due_months && picked.length === 0}>Create campaign</Button>
        </form>
      </Modal>

      <Modal open={showReferralForm} onClose={() => setShowReferralForm(false)} title="New referral">
        <form onSubmit={handleCreateReferral} className="space-y-4">
          <div>
            <Label>Referred by (existing patient)</Label>
            <PatientPicker value={referrer} onChange={setReferrer} allowCreate={false} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="rf-name">New person&apos;s name</Label>
              <input id="rf-name" required value={referralForm.referred_name} onChange={(e) => setReferralForm({ ...referralForm, referred_name: e.target.value })} className={input} />
            </div>
            <div>
              <Label htmlFor="rf-phone">Phone</Label>
              <input id="rf-phone" inputMode="tel" value={referralForm.referred_phone} onChange={(e) => setReferralForm({ ...referralForm, referred_phone: e.target.value })} className={input} />
            </div>
          </div>
          <Button type="submit" className="w-full">Save referral</Button>
        </form>
      </Modal>
    </div>
  );
}

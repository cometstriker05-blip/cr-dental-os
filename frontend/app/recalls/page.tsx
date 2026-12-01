"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BellRing, MessageCircle, Phone, Plus } from "lucide-react";
import { api } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import Segmented from "@/components/Segmented";
import Tabs from "@/components/Tabs";
import EmptyState from "@/components/EmptyState";
import CrmPanel from "@/components/CrmPanel";
import { RowsSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { useChannels } from "@/lib/channels";
import { getClinic } from "@/lib/clinic";
import { firstName, formatDate, phoneForLinks } from "@/lib/format";

type Tab = "due" | "campaigns" | "referrals";

function recallMessage(name: string) {
  const c = getClinic();
  return `Hello ${firstName(name)}, it's been a while since your last visit to ${c.clinic_name}. A routine check-up and cleaning every six months keeps small problems from becoming big ones. Reply here to book a convenient time${c.phone ? `, or call ${c.phone}` : ""}.`;
}

function monthsSince(iso?: string) {
  if (!iso) return null;
  const d = new Date(iso);
  const now = new Date();
  return (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
}

function DueList() {
  const { toast } = useToast();
  const channels = useChannels();
  const [months, setMonths] = useState<"6" | "9" | "12">("6");
  const [due, setDue] = useState<any[] | null>(null);
  const [contacted, setContacted] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState<string | null>(null);

  useEffect(() => {
    setDue(null);
    api.recallDue(Number(months)).then(setDue).catch((e) => { toast(e.message, "error"); setDue([]); });
  }, [months, toast]);

  async function sendAutomatically(p: any, channel: "whatsapp" | "email") {
    setSending(p.patient_id);
    try {
      const log = await api.sendRecall(p.patient_id, channel);
      if (log.status === "sent") {
        toast(`Recall ${channel === "email" ? "emailed" : "sent"} to ${p.full_name}`, "success");
        setContacted((s) => new Set(s).add(p.patient_id));
      } else toast(log.error || "Could not send", "error");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSending(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-sm text-muted">
          {due ? `${due.length} patient${due.length === 1 ? "" : "s"} with no visit in ${months}+ months and nothing booked.` : "Finding patients due for a check-up…"}
        </p>
        <Segmented size="sm" label="Due after" value={months} onChange={setMonths}
          options={[["6", "6 months"], ["9", "9 months"], ["12", "1 year"]]} />
      </div>
      <div className="border border-line rounded-xl bg-surface">
        {due === null ? <RowsSkeleton rows={5} /> : due.length === 0 ? (
          <EmptyState icon={BellRing} title="Everyone is up to date">No patient is overdue for a check-up at this interval.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {due.map((p) => {
              const done = contacted.has(p.patient_id);
              const m = monthsSince(p.last_visit);
              return (
                <li key={p.patient_id} className={`px-5 py-3 flex flex-wrap items-center gap-4 ${done ? "opacity-50" : ""}`}>
                  <div className="flex-1 min-w-[12rem]">
                    <Link href={`/patients/${p.patient_id}`} className="text-sm font-medium text-ink hover:text-clinical">{p.full_name}</Link>
                    <p className="text-xs text-muted">
                      Last visit {formatDate(p.last_visit)}{m != null ? ` · ${m} months ago` : ""}{p.phone ? ` · ${p.phone}` : ""}
                    </p>
                  </div>
                  {p.phone && (
                    <div className="flex items-center gap-1.5">
                      <Button asChild size="sm" variant="ghost">
                        <a href={`tel:+${phoneForLinks(p.phone)}`} onClick={() => setContacted((s) => new Set(s).add(p.patient_id))}><Phone size={14} /> Call</a>
                      </Button>
                      <Button asChild size="sm" variant="outline">
                        <a target="_blank" rel="noreferrer" onClick={() => setContacted((s) => new Set(s).add(p.patient_id))}
                          href={`https://wa.me/${phoneForLinks(p.phone)}?text=${encodeURIComponent(recallMessage(p.full_name))}`}>
                          <MessageCircle size={14} /> WhatsApp
                        </a>
                      </Button>
                      {channels.has("twilio_whatsapp") && (
                        <Button size="sm" variant="ghost" disabled={sending === p.patient_id} onClick={() => sendAutomatically(p, "whatsapp")} title="Send automatically through Twilio">
                          Auto-send
                        </Button>
                      )}
                      {channels.has("smtp") && p.email && (
                        <Button size="sm" variant="ghost" disabled={sending === p.patient_id} onClick={() => sendAutomatically(p, "email")} title={`Email ${p.email}`}>
                          Email
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted mt-3">
        WhatsApp opens a ready-to-send message on this computer or phone. Patients drop off this list once they book.
      </p>
    </div>
  );
}

function RecallsInner() {
  const params = useSearchParams();
  const initial = params.get("tab");
  const [tab, setTab] = useState<Tab>(initial === "campaigns" || initial === "referrals" ? initial : "due");
  const [createKey, setCreateKey] = useState(0);

  return (
    <div>
      <PageHeader
        title="Recalls"
        actions={tab !== "due" && (
          <Button onClick={() => setCreateKey((k) => k + 1)}><Plus size={16} /> {tab === "campaigns" ? "New campaign" : "New referral"}</Button>
        )}
      />
      <Tabs label="Recalls" value={tab} onChange={setTab} className="mb-5"
        tabs={[["due", "Due for a check-up"], ["campaigns", "Campaigns"], ["referrals", "Referrals"]]} />
      {tab === "due" ? <DueList /> : <CrmPanel tab={tab} createKey={createKey} />}
    </div>
  );
}

export default function RecallsPage() {
  return (
    <Suspense>
      <RecallsInner />
    </Suspense>
  );
}

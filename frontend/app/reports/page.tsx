"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { api, downloadFile } from "@/lib/api";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/StatCard";
import Segmented from "@/components/Segmented";
import EmptyState from "@/components/EmptyState";
import { StatCardSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { PAYMENT_METHODS } from "@/lib/print";
import { dateKey, formatDate, formatINR } from "@/lib/format";

type Preset = "month" | "last_month" | "quarter" | "fy" | "custom";

function presetRange(p: Preset): [Date, Date] {
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  if (p === "last_month") return [new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0)];
  if (p === "quarter") return [new Date(t.getFullYear(), t.getMonth() - 2, 1), today];
  if (p === "fy") return [new Date(t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1, 3, 1), today];
  return [new Date(t.getFullYear(), t.getMonth(), 1), today];
}

function Panel({ title, sub, children, className = "" }: { title: string; sub?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`border border-line rounded-xl bg-surface ${className}`}>
      <div className="px-5 pt-4 pb-3">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {sub && <p className="text-xs text-muted mt-0.5">{sub}</p>}
      </div>
      <div className="px-5 pb-5">{children}</div>
    </section>
  );
}

/** Single-measure horizontal bars with the value written at the end. */
function BarList({ rows, format = formatINR, empty }: { rows: { label: string; value: number; note?: string }[]; format?: (n: number) => string; empty: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  if (rows.length === 0) return <p className="text-sm text-muted py-4">{empty}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${format(r.value)}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm mb-1">
            <span className="text-ink truncate">{r.label}{r.note && <span className="text-muted"> · {r.note}</span>}</span>
            <span className="font-mono text-ink shrink-0">{format(r.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-ink/[0.05]">
            {r.value > 0 && <div className="h-2 rounded-full bg-clinical" style={{ width: `${Math.max((r.value / max) * 100, 1.5)}%` }} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

function TrendChart({ points, granularity }: { points: { label: string; value: number }[]; granularity: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...points.map((p) => p.value), 1);
  const label = (s: string) => granularity === "month"
    ? new Date(s + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "2-digit" })
    : new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  // Axis ticks: day numbers, with the month name where it starts or changes.
  const tick = (s: string, i: number) => {
    if (granularity === "month") return label(s);
    const d = new Date(s + "T00:00:00");
    return i === 0 || d.getDate() === 1 ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : String(d.getDate());
  };
  const tickEvery = Math.ceil(points.length / 10);
  const h = hover != null ? points[hover] : null;
  return (
    <div>
      <div className="h-5 mb-1 text-xs text-muted">
        {h ? <><span className="text-ink">{label(h.label)}</span> · <span className="font-mono text-ink">{formatINR(h.value)}</span></> : "Hover a bar for the exact amount"}
      </div>
      <div className="flex items-end gap-[2px] h-44 border-b border-line" role="img" aria-label="Collections over the period; see the table below for values"
        onMouseLeave={() => setHover(null)}>
        {points.map((p, i) => (
          <div key={p.label} className="flex-1 h-full flex items-end" onMouseEnter={() => setHover(i)}>
            <div className={`w-full rounded-t-[4px] transition-colors ${hover === i ? "bg-clinical" : "bg-clinical/60"}`}
              style={{ height: `${p.value > 0 ? Math.max((p.value / max) * 100, 1.5) : 0}%` }} />
          </div>
        ))}
      </div>
      <div className="flex gap-[2px] mt-1.5">
        {points.map((p, i) => (
          <span key={p.label} className="flex-1 text-center font-mono text-[10px] text-muted whitespace-nowrap overflow-visible">{i % tickEvery === 0 ? tick(p.label, i) : ""}</span>
        ))}
      </div>
      <details className="mt-3">
        <summary className="text-xs text-muted cursor-pointer hover:text-ink">Show as table</summary>
        <table className="mt-2 w-full text-sm">
          <tbody className="divide-y divide-line">
            {points.filter((p) => p.value > 0).map((p) => (
              <tr key={p.label}><td className="py-1 text-muted">{label(p.label)}</td><td className="py-1 text-right font-mono">{formatINR(p.value)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export default function ReportsPage() {
  const { toast } = useToast();
  const [me, setMe] = useState<any>(null);
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState<[string, string]>(() => {
    const [a, b] = presetRange("month");
    return [dateKey(a), dateKey(b)];
  });
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const [from, to] = useMemo(() => {
    if (preset === "custom") return custom;
    const [a, b] = presetRange(preset);
    return [dateKey(a), dateKey(b)];
  }, [preset, custom]);

  useEffect(() => { api.me().then(setMe).catch(() => {}); }, []);
  useEffect(() => {
    setData(null);
    setError(null);
    api.reportSummary({ date_from: from, date_to: to }).then(setData).catch((e) => setError(e.message));
  }, [from, to]);

  async function exportCsv(kind: "patients" | "invoices") {
    try {
      if (kind === "patients") await downloadFile("/reports/export/patients.csv", `patients-${dateKey(new Date())}.csv`);
      else await downloadFile(`/reports/export/invoices.csv?date_from=${from}&date_to=${to}`, `invoices-${from}-to-${to}.csv`);
    } catch (e: any) {
      toast(e.message, "error");
    }
  }

  const aging = data?.outstanding_aging;
  const agingTotal = aging ? Object.values(aging).reduce((s: number, v: any) => s + v, 0) : 0;

  return (
    <div>
      <PageHeader
        eyebrow="Reports"
        title="Practice performance"
        description={`${formatDate(from)} – ${formatDate(to)}`}
        actions={
          <>
            <Segmented label="Period" value={preset} onChange={setPreset}
              options={[["month", "This month"], ["last_month", "Last month"], ["quarter", "3 months"], ["fy", "This FY"], ["custom", "Custom"]]} />
            {me?.role === "admin" && (
              <>
                <Button variant="outline" onClick={() => exportCsv("invoices")}><Download size={15} /> Invoices</Button>
                <Button variant="outline" onClick={() => exportCsv("patients")}><Download size={15} /> Patients</Button>
              </>
            )}
          </>
        }
      />

      {preset === "custom" && (
        <div className="flex flex-wrap items-center gap-2 mb-6 text-sm">
          <input type="date" aria-label="From" value={custom[0]} max={custom[1]} onChange={(e) => setCustom([e.target.value, custom[1]])}
            className="border border-line rounded-lg px-3 h-9 bg-surface text-ink font-mono text-xs" />
          <span className="text-muted">to</span>
          <input type="date" aria-label="To" value={custom[1]} min={custom[0]} onChange={(e) => setCustom([custom[0], e.target.value])}
            className="border border-line rounded-lg px-3 h-9 bg-surface text-ink font-mono text-xs" />
        </div>
      )}

      {error && <p className="text-sm text-danger mb-4">{error}</p>}

      {!data && !error && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)}</div>
      )}

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Collected" value={formatINR(data.collected)} sub="Money received in the period" tone="success" />
            <StatCard label="Invoiced" value={formatINR(data.invoiced)} sub={`${data.invoice_count} invoices · avg ${formatINR(data.average_invoice)}`} tone="clinical" />
            <StatCard label="Patients seen" value={String(data.patients.seen)} sub={`${data.patients.new} new · ${data.patients.returning} returning`} tone="accent" />
            <StatCard label="No-show rate" value={`${data.appointments.no_show_rate}%`}
              sub={`${data.appointments.no_show} no-shows · ${data.appointments.cancelled} cancelled`}
              tone={data.appointments.no_show_rate > 10 ? "danger" : "clinical"} />
          </div>

          <Panel title="Collections" sub={data.trend_granularity === "month" ? "By month" : "By day"}>
            {data.collected > 0 ? <TrendChart points={data.trend} granularity={data.trend_granularity} /> : (
              <EmptyState compact title="No payments in this period" />
            )}
          </Panel>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <Panel title="Top treatments" sub="Amount invoiced, before discounts">
              <BarList empty="No invoices in this period."
                rows={data.treatments.map((t: any) => ({ label: t.name, value: t.amount, note: `${t.count}×` }))} />
            </Panel>
            <div className="space-y-6">
              <Panel title="How patients paid" sub="Share of money collected">
                <BarList empty="No payments in this period."
                  rows={Object.entries(data.collected_by_method).map(([m, v]) => ({
                    label: PAYMENT_METHODS[m] || m, value: v as number,
                    note: data.collected ? `${Math.round(((v as number) / data.collected) * 100)}%` : undefined,
                  }))} />
              </Panel>
              <Panel title="Unpaid bills by age" sub={<>As of today · <span className="font-mono text-ink">{formatINR(agingTotal)}</span> outstanding</>}>
                <BarList empty="Nothing outstanding."
                  rows={agingTotal ? [
                    { label: "Under 30 days", value: aging["0_30"] },
                    { label: "31–60 days", value: aging["31_60"] },
                    { label: "61–90 days", value: aging["61_90"] },
                    { label: "Over 90 days", value: aging["90_plus"] },
                  ] : []} />
              </Panel>
            </div>
          </div>

          <Panel title="Doctors" sub="Completed visits and work billed from their appointments">
            {data.doctors.length === 0 ? <p className="text-sm text-muted py-4">No visits in this period.</p> : (
              <div className="overflow-x-auto -mx-5">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-[0.1em] text-muted border-b border-line">
                      <th className="px-5 py-2 font-medium">Doctor</th>
                      <th className="px-3 py-2 font-medium text-right">Visits</th>
                      <th className="px-3 py-2 font-medium text-right">No-shows</th>
                      <th className="px-5 py-2 font-medium text-right">Billed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.doctors.map((d: any) => (
                      <tr key={d.name}>
                        <td className="px-5 py-2.5 text-ink">{d.name}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{d.visits}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-muted">{d.no_shows}</td>
                        <td className="px-5 py-2.5 text-right font-mono">{formatINR(d.invoiced)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

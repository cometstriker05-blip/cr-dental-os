import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { dayLabel, todayIso } from "@/lib/time";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { LabActions } from "./LabActions";

export const metadata = { title: "Lab work" };

export default async function Lab() {
  await requireSession();
  const db = await getDb();
  const rows = await db.select({ l: s.labOrders, name: s.patients.name, pid: s.patients.id }).from(s.labOrders)
    .innerJoin(s.patients, eq(s.patients.id, s.labOrders.patientId)).orderBy(asc(s.labOrders.dueOn), desc(s.labOrders.id));
  const today = todayIso();
  const groups = [
    { key: "sent", title: "At the lab", empty: "Nothing at the lab." },
    { key: "received", title: "Back from the lab, to fit", empty: "Nothing waiting to be fitted." },
    { key: "fitted", title: "Fitted", empty: "" },
  ] as const;

  return (
    <>
      <PageHeader title="Lab work" sub="Crowns, bridges, dentures and aligners: what's out at the lab and when it's due back." />
      <div className="flex flex-col gap-6">
        {groups.map((g) => {
          const list = rows.filter((r) => r.l.status === g.key).slice(0, g.key === "fitted" ? 15 : 100);
          if (g.key === "fitted" && !list.length) return null;
          return (
            <section key={g.key}>
              <h2 className="text-[13px] font-medium text-muted mb-2 px-1">{g.title} · {list.length}</h2>
              {list.length === 0 ? <Card><Empty title={g.empty} /></Card> : (
                <Card className="divide-y divide-line">
                  {list.map(({ l, name, pid }) => {
                    const late = l.status === "sent" && l.dueOn && l.dueOn < today;
                    return (
                      <div key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                        <div className="min-w-[200px] flex-1">
                          <Link href={`/patients/${pid}`} className="font-medium hover:underline underline-offset-2">{name}</Link>
                          <p className="text-[13px] text-muted">{[l.work, l.teeth && `tooth ${l.teeth}`, l.shade && `shade ${l.shade}`, l.lab].filter(Boolean).join(" · ")}</p>
                        </div>
                        {l.status === "sent" && l.dueOn && <Badge tone={late ? "red" : l.dueOn === today ? "amber" : "neutral"}>{late ? `Late · was due ${dayLabel(l.dueOn)}` : `Due ${dayLabel(l.dueOn)}`}</Badge>}
                        <LabActions id={l.id} status={l.status} />
                      </div>
                    );
                  })}
                </Card>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

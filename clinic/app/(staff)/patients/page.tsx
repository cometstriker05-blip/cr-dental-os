import Link from "next/link";
import { desc, ilike, or, sql } from "drizzle-orm";
import { ChevronRight, Search } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { balances } from "@/lib/money";
import { fmtStamp } from "@/lib/time";
import { fmtPhone, inr, sexLabel } from "@/lib/format";
import { Alerts, Avatar, Card, Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Patients" };

export default async function Patients({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireSession();
  const q = ((await searchParams).q ?? "").trim();
  const db = await getDb();
  const digits = q.replace(/\D/g, "");
  const where = q
    ? or(ilike(s.patients.name, `%${q}%`), ilike(s.patients.opNo, `%${q}%`), digits.length >= 3 ? ilike(s.patients.phone, `%${digits}%`) : sql`false`)
    : undefined;
  const list = await db.select().from(s.patients).where(where).orderBy(desc(s.patients.id)).limit(100);
  const bal = list.length ? await balances(list.map((p) => p.id)) : [];
  const total = (await db.select({ n: sql<number>`count(*)::int` }).from(s.patients))[0].n;

  return (
    <>
      <PageHeader title="Patients" sub={`${total} on record`} />
      <form className="relative mb-4 max-w-[520px]">
        <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
        <input name="q" defaultValue={q} className="input h-11 pl-10 text-[15px]" placeholder="Search by name, phone or OP number" autoComplete="off" />
      </form>
      {list.length === 0 ? <Card><Empty title={q ? `No one matches "${q}"` : "No patients yet"}>Patients are added when reception books them.</Empty></Card> : (
        <Card className="divide-y divide-line">
          {list.map((p) => {
            const b = bal.find((x) => x.id === p.id);
            return (
              <Link key={p.id} href={`/patients/${p.id}`} className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-sunken/60">
                <Avatar name={p.name} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">{p.name}<span className="text-muted font-normal">{p.age != null ? ` · ${p.age}` : ""}{p.sex ? ` ${sexLabel(p.sex).toLowerCase()}` : ""}</span></p>
                  <p className="text-[13px] text-muted tnum truncate">{[p.opNo ?? "No OP number yet", fmtPhone(p.phone), p.area, b?.lastVisit && `seen ${fmtStamp(b.lastVisit).split(",")[0]}`].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="hidden md:block"><Alerts alerts={p.alerts} /></div>
                {b && b.due > 0 && <span className="text-[13px] text-amber font-medium tnum whitespace-nowrap">Due {inr(b.due)}</span>}
                <ChevronRight size={18} className="text-faint" />
              </Link>
            );
          })}
        </Card>
      )}
    </>
  );
}

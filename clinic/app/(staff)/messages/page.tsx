import Link from "next/link";
import { asc, desc, eq, sql } from "drizzle-orm";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { live } from "@/lib/wa";
import { fmtClock, fmtStamp } from "@/lib/time";
import { fmtPhone } from "@/lib/format";
import { Avatar, Card, Empty, PageHeader, cx } from "@/components/ui";
import { Thread } from "./Thread";

export const metadata = { title: "WhatsApp" };

export default async function Messages({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await requireSession("reception");
  const db = await getDb();
  const convos = await db.select({
    phone: s.messages.phone, last: sql<string>`max(${s.messages.createdAt})`,
    pid: sql<number>`max(${s.messages.patientId})`,
  }).from(s.messages).groupBy(s.messages.phone).orderBy(desc(sql`max(${s.messages.createdAt})`));
  const people = convos.length ? await db.select({ id: s.patients.id, name: s.patients.name }).from(s.patients) : [];
  const nameOf = (pid: number | null, phone: string) => people.find((p) => p.id === pid)?.name ?? fmtPhone(phone);

  const sel = (await searchParams).p ?? convos[0]?.phone;
  const thread = sel ? await db.select().from(s.messages).where(eq(s.messages.phone, sel)).orderBy(asc(s.messages.createdAt), asc(s.messages.id)) : [];
  const selPid = convos.find((c) => c.phone === sel)?.pid ?? null;
  const simulated = !live();

  return (
    <>
      <PageHeader title="WhatsApp" sub={simulated
        ? "Simulator: nothing leaves this app yet. Tap the buttons in a chat to act as the patient."
        : "Everything sent to patients from the clinic's WhatsApp number, and their replies."} />
      <Card className="grid md:grid-cols-[300px_1fr] overflow-hidden min-h-[560px]">
        <div className={cx("border-r border-line overflow-y-auto max-h-[70dvh]", sel && "hidden md:block")}>
          {convos.length === 0 ? <Empty title="No messages yet" /> : convos.map((c) => (
            <Link key={c.phone} href={`/messages?p=${c.phone}`} className={cx("flex items-center gap-3 px-4 py-3 border-b border-line", c.phone === sel ? "bg-brand-soft/60" : "hover:bg-sunken")}>
              <Avatar name={nameOf(c.pid, c.phone)} size={34} />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium truncate">{nameOf(c.pid, c.phone)}</p>
                <p className="text-xs text-muted tnum">{fmtPhone(c.phone)}</p>
              </div>
              <span className="text-[11px] text-faint tnum">{fmtStamp(c.last).split(",")[0]}</span>
            </Link>
          ))}
        </div>
        {sel ? (
          <Thread
            phone={sel} name={nameOf(selPid, sel)} patientId={selPid} simulated={simulated}
            messages={thread.map((m) => ({ id: m.id, dir: m.direction, body: m.body, at: fmtClock(m.createdAt), day: fmtStamp(m.createdAt).split(",")[0], link: m.link, linkLabel: (m.context as any)?.linkLabel, docName: m.docName, docUrl: m.docUrl, buttons: m.buttons, tapped: (m.context as any)?.tapped, status: m.status, error: m.error }))}
          />
        ) : <div className="hidden md:grid place-items-center text-muted text-sm">Pick a chat</div>}
      </Card>
    </>
  );
}

import { eq } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { dayLabel, fmtDate, fmtTime } from "@/lib/time";
import { LogoMark } from "@/components/Logo";
import { IntakeForm } from "./IntakeForm";

export const metadata = { title: "Booking details" };
export const dynamic = "force-dynamic";

export default async function FormPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ desk?: string }> }) {
  const { token } = await params;
  const desk = (await searchParams).desk === "1" && !!(await getSession());
  const db = await getDb();
  const [a] = await db.select().from(s.appointments).where(eq(s.appointments.formToken, token));
  const [c] = await db.select().from(s.clinic).limit(1);
  if (!a) return <Shell clinic={c?.name ?? "Dental OS"}><p className="text-[15px]">This link has expired. Please call the clinic to book.</p></Shell>;
  const [p] = await db.select().from(s.patients).where(eq(s.patients.id, a.patientId));
  const doneAlready = a.status !== "awaiting_form" && a.status !== "requested";
  const when = `${dayLabel(a.date) === "Today" || dayLabel(a.date) === "Tomorrow" ? dayLabel(a.date) : fmtDate(a.date, { weekday: "long", day: "numeric", month: "short" })}, ${fmtTime(a.time)}`;

  return (
    <Shell clinic={c.name} desk={desk}>
      <div className="rounded-2xl bg-brand-soft px-4 py-3.5 mb-6">
        <p className="text-xs text-brand-ink/80">Your booking</p>
        <p className="text-[16px] font-semibold text-brand-ink">{when}</p>
        <p className="text-[13.5px] text-brand-ink/90">{a.reason} · {c.address}</p>
      </div>
      {doneAlready || a.status === "requested" ? (
        <div className="text-center py-6">
          <p className="text-[17px] font-semibold">Thank you, we have your details</p>
          <p className="text-[14px] text-muted mt-1">{a.status === "requested" ? "Reception will confirm your time on WhatsApp shortly." : "Your booking is confirmed. See you soon."}</p>
        </div>
      ) : (
        <IntakeForm token={token} desk={desk} initial={{ name: p.name, age: p.age?.toString() ?? "", sex: p.sex ?? "", guardian: p.guardian ?? "", area: p.area ?? "" }} clinic={c.name} />
      )}
    </Shell>
  );
}

function Shell({ clinic, desk, children }: { clinic: string; desk?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-surface">
      <header className="flex items-center gap-2.5 px-5 h-14 border-b border-line max-w-[560px] mx-auto">
        <LogoMark size={26} />
        <span className="font-semibold text-[15px] flex-1 truncate">{clinic}</span>
        {desk && <a href="/requests" className="text-[13px] text-muted hover:text-ink">Back to requests</a>}
      </header>
      <main className="px-5 pt-5 pb-16 max-w-[560px] mx-auto">
        {desk && <p className="text-[13px] rounded-lg bg-amber-soft text-amber px-3 py-2 mb-4">You are filling this in for the patient. Ask each question as it appears.</p>}
        {children}
      </main>
    </div>
  );
}

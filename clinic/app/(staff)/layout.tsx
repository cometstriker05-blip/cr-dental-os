import { and, eq, inArray, sql } from "drizzle-orm";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { todayIso } from "@/lib/time";
import { Nav, type NavItem } from "@/components/Nav";
import { Assistant } from "@/components/Assistant";
import { ToastProvider } from "@/components/client";

export const dynamic = "force-dynamic";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const me = await requireSession();
  const db = await getDb();
  const today = todayIso();

  const [clinicRow] = await db.select({ name: s.clinic.name }).from(s.clinic).limit(1);
  const counts = await db
    .select({ status: s.appointments.status, n: sql<number>`count(*)::int` })
    .from(s.appointments)
    .where(and(eq(s.appointments.date, today), inArray(s.appointments.status, ["requested", "arrived", "in_chair"])))
    .groupBy(s.appointments.status);
  const allRequests = await db.select({ n: sql<number>`count(*)::int` }).from(s.appointments).where(eq(s.appointments.status, "requested"));
  const n = (st: string) => counts.find((c) => c.status === st)?.n ?? 0;
  const unbilled = await db.execute(sql`
    select count(*)::int as n from patients p
    where (select coalesce(sum((w->>'fee')::int),0) from visits v, jsonb_array_elements(v.work) w where v.patient_id = p.id and v.status = 'signed')
        > (select coalesce(sum(amount),0) from payments where patient_id = p.id)
      and exists (select 1 from visits v where v.patient_id = p.id and v.status = 'signed' and v.created_at::date >= current_date - 1)`);
  const due = Number(((unbilled as any).rows ?? unbilled)[0]?.n ?? 0);

  const waiting = n("arrived") + n("in_chair");
  const reception: NavItem[] = [
    { key: "today", href: "/today", label: "Today" },
    { key: "requests", href: "/requests", label: "Requests", count: allRequests[0]?.n ?? 0, urgent: true },
    { key: "patients", href: "/patients", label: "Patients" },
    { key: "billing", href: "/billing", label: "Billing", count: due },
    { key: "lab", href: "/lab", label: "Lab work" },
    { key: "messages", href: "/messages", label: "WhatsApp" },
  ];
  const doctor: NavItem[] = [
    { key: "queue", href: "/queue", label: "Patients today", count: waiting },
    { key: "patients", href: "/patients", label: "All patients" },
    { key: "lab", href: "/lab", label: "Lab work" },
  ];
  const items = me.role === "doctor" ? doctor
    : me.role === "admin" ? [reception[0], reception[1], { key: "queue", href: "/queue", label: "Doctor", count: waiting } as NavItem, ...reception.slice(2), { key: "settings", href: "/settings", label: "Settings" } as NavItem]
    : reception;

  return (
    <ToastProvider>
    <div className="min-h-dvh">
      <Nav items={items} clinic={clinicRow?.name ?? "Dental OS"} user={me.name} role={me.role} />
      <main className="lg:pl-[232px] pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-10">
        <div className="mx-auto max-w-[1180px] px-4 sm:px-6 lg:px-8 pt-5 lg:pt-8">{children}</div>
      </main>
      <Assistant />
    </div>
    </ToastProvider>
  );
}

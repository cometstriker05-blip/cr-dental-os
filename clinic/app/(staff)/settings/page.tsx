import { asc } from "drizzle-orm";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { aiReady } from "@/lib/ai";
import { live } from "@/lib/wa";
import { PageHeader } from "@/components/ui";
import { SettingsForms } from "./SettingsForms";

export const metadata = { title: "Settings" };

export default async function Settings() {
  await requireSession("admin");
  const db = await getDb();
  const [clinic] = await db.select().from(s.clinic).limit(1);
  const doctors = await db.select().from(s.doctors).orderBy(asc(s.doctors.id));
  const fees = await db.select().from(s.procedures).orderBy(asc(s.procedures.id));
  const meds = await db.select().from(s.medicines).orderBy(asc(s.medicines.id));
  const staff = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role }).from(s.users).orderBy(asc(s.users.id));

  return (
    <>
      <PageHeader title="Settings" sub="What prints on prescriptions and receipts, fees, medicines and who can sign in." />
      <SettingsForms
        clinic={{ name: clinic.name, address: clinic.address, phone: clinic.phone, emergencyPhone: clinic.emergencyPhone, gstin: clinic.gstin ?? "", openTimes: clinic.openTimes.replace(/,/g, ", "), slotMinutes: clinic.slotMinutes }}
        doctors={doctors} fees={fees} meds={meds.map((m) => ({ name: m.name, short: m.short, dose: m.dose, days: m.days, group: m.group }))} staff={staff}
        status={{ whatsapp: live(), ai: aiReady(), bridge: Boolean(process.env.BRIDGE_KEY), reminders: Boolean(process.env.CRON_SECRET) }}
      />
    </>
  );
}

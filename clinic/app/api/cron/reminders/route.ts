import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db";
import { sendReminder } from "@/lib/notify";
import { todayIso } from "@/lib/time";

/** Runs every evening: a WhatsApp reminder for each confirmed booking tomorrow. */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return new Response("Forbidden", { status: 403 });
  const db = await getDb();
  const due = await db.select({ id: s.appointments.id }).from(s.appointments)
    .where(and(eq(s.appointments.date, todayIso(1)), eq(s.appointments.status, "confirmed"), isNull(s.appointments.remindedAt)));
  for (const a of due) await sendReminder(a.id);
  return Response.json({ reminded: due.length });
}

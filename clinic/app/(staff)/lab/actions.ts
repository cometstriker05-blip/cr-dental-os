"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { send } from "@/lib/wa";

export async function setLabStatus(id: number, status: "received" | "fitted") {
  await requireSession();
  const db = await getDb();
  const [l] = await db.update(s.labOrders).set({ status }).where(eq(s.labOrders.id, id)).returning();
  if (status === "received") {
    const [p] = await db.select().from(s.patients).where(eq(s.patients.id, l.patientId));
    const [c] = await db.select().from(s.clinic).limit(1);
    await send({
      patientId: p.id, phone: p.phone,
      body: `Good news, ${p.name.split(/\s+/)[0]}: your ${l.work.toLowerCase()} is ready at ${c.name}. Reply here or call ${c.phone} to book the fitting.`,
      template: { name: "lab_work_ready", params: [p.name.split(/\s+/)[0], l.work.toLowerCase(), c.name, c.phone] },
    });
  }
  revalidatePath("/lab");
  return { ok: true as const, msg: status === "received" ? "Marked received. Patient told on WhatsApp" : "Marked fitted" };
}

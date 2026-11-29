"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { balanceOf } from "@/lib/money";
import { token } from "@/lib/format";
import { sendReceipt } from "@/lib/notify";

export async function recordPayment(patientId: number, amount: number, method: string) {
  await requireSession("reception");
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false as const, error: "Enter the amount received." };
  if (!["UPI", "Cash", "Card"].includes(method)) return { ok: false as const, error: "Pick how they paid." };
  const db = await getDb();
  const [c] = await db.select().from(s.clinic).limit(1);
  const [pay] = await db.insert(s.payments).values({
    patientId, amount: Math.round(amount), method, receiptNo: `R-${c.nextReceipt}`, docToken: token(),
  }).returning();
  await db.update(s.clinic).set({ nextReceipt: c.nextReceipt + 1 }).where(eq(s.clinic.id, c.id));
  const bal = await balanceOf(patientId);
  await sendReceipt(pay.id, bal.due);
  revalidatePath("/", "layout");
  return { ok: true as const, msg: `Saved ${pay.receiptNo}. Receipt sent on WhatsApp`, id: pay.id, url: `/d/${pay.docToken}/receipt.pdf` };
}

"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { handleButton } from "@/lib/notify";
import { live, recordIncoming } from "@/lib/wa";

/** Simulator only: act as the patient tapping a button or typing a reply. */
export async function tapAsPatient(messageId: number, buttonId: string) {
  await requireSession();
  if (live()) return { ok: false as const, error: "Real WhatsApp is connected; patients reply from their phones." };
  const db = await getDb();
  const [m] = await db.select().from(s.messages).where(eq(s.messages.id, messageId));
  const b = m?.buttons?.find((x) => x.id === buttonId);
  if (!m || !b) return { ok: false as const, error: "That button is gone." };
  await db.update(s.messages).set({ context: { ...(m.context ?? {}), tapped: b.id } }).where(eq(s.messages.id, m.id));
  await handleButton(m.phone, b.id, b.title);
  revalidatePath("/", "layout");
  return { ok: true as const };
}

export async function typeAsPatient(phone: string, body: string) {
  await requireSession();
  if (live() || !body.trim()) return { ok: false as const, error: "Nothing to send." };
  await recordIncoming(phone, body.trim());
  revalidatePath("/messages");
  return { ok: true as const };
}

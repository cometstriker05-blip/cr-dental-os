"use server";

import { and, eq, gte, ilike, inArray, sql } from "drizzle-orm";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";
import { aiReady, generate } from "@/lib/ai";
import { balances } from "@/lib/money";
import { fmtTime, todayIso } from "@/lib/time";
import { inr } from "@/lib/format";

export type Answer = { text: string; links?: { href: string; label: string }[] };

async function snapshot() {
  const db = await getDb();
  const today = todayIso();
  const appts = await db.select({ id: s.appointments.id, time: s.appointments.time, status: s.appointments.status, reason: s.appointments.reason, pid: s.patients.id, name: s.patients.name })
    .from(s.appointments).innerJoin(s.patients, eq(s.patients.id, s.appointments.patientId)).where(eq(s.appointments.date, today));
  const collected = (await db.select({ n: sql<number>`coalesce(sum(${s.payments.amount}),0)::int`, c: sql<number>`count(*)::int` }).from(s.payments)
    .where(gte(s.payments.createdAt, new Date(today + "T00:00:00+05:30"))))[0];
  const dues = (await balances()).filter((b) => b.due > 0).sort((a, b) => b.due - a.due).slice(0, 8);
  const requests = (await db.select({ n: sql<number>`count(*)::int` }).from(s.appointments).where(inArray(s.appointments.status, ["requested"])))[0].n;
  return { today, appts, collected, dues, requests };
}

export async function ask(question: string): Promise<Answer> {
  await requireSession();
  const q = question.toLowerCase();
  const snap = await snapshot();
  const db = await getDb();

  const find = q.match(/^(find|search|open|show)\s+(.+)/);
  const nameHits = find ? await db.select({ id: s.patients.id, name: s.patients.name, opNo: s.patients.opNo }).from(s.patients).where(ilike(s.patients.name, `%${find[2].trim()}%`)).limit(5) : [];

  if (aiReady()) {
    try {
      const text = await generate({
        system: "You help the front desk and dentist of a small dental clinic in Chennai. Answer in plain, short English (2–4 sentences or a short list). Use only the data given. Money is in rupees. If something isn't in the data, say so and suggest where in the app to look (Today, Requests, Patients, Billing, Lab).",
        parts: [{ text: `Data:\n${JSON.stringify({ ...snap, nameHits })}\n\nQuestion: ${question}` }],
        temperature: 0.2, maxTokens: 600,
      });
      return { text: text.trim(), links: nameHits.map((p) => ({ href: `/patients/${p.id}`, label: `Open ${p.name}` })) };
    } catch { /* fall back to the simple answers below */ }
  }

  if (find) {
    if (!nameHits.length) return { text: `No patient named "${find[2]}".` };
    return { text: nameHits.length === 1 ? "Found:" : `${nameHits.length} matches:`, links: nameHits.map((p) => ({ href: `/patients/${p.id}`, label: `${p.name}${p.opNo ? ` · ${p.opNo}` : ""}` })) };
  }
  if (/wait|queue|doctor/.test(q)) {
    const w = snap.appts.filter((a) => a.status === "arrived" || a.status === "in_chair");
    return { text: w.length ? w.map((a) => `${fmtTime(a.time)} · ${a.name} · ${a.status === "in_chair" ? "with the doctor" : "waiting"}`).join("\n") : "Nobody is waiting right now." };
  }
  if (/collect|earn|money today|revenue|paid today/.test(q)) return { text: `Collected today: ${inr(snap.collected.n)} from ${snap.collected.c} payment${snap.collected.c === 1 ? "" : "s"}.` };
  if (/owe|due|balance|pending pay/.test(q)) {
    return snap.dues.length
      ? { text: snap.dues.map((d) => `${d.name}: ${inr(d.due)}`).join("\n"), links: [{ href: "/billing", label: "Open billing" }] }
      : { text: "Nobody owes the clinic anything." };
  }
  if (/request|confirm/.test(q)) return { text: `${snap.requests} booking${snap.requests === 1 ? "" : "s"} waiting for your confirmation.`, links: [{ href: "/requests", label: "Open requests" }] };
  if (/today|booked|appointment/.test(q)) {
    const live = snap.appts.filter((a) => !["cancelled", "no_show", "awaiting_form"].includes(a.status));
    return { text: `${live.length} booked today.\n` + live.map((a) => `${fmtTime(a.time)} · ${a.name} · ${a.reason}`).join("\n") };
  }
  return { text: "I can tell you who's waiting, who's booked today, what was collected, who owes money, or find a patient (\"find Meena\")." };
}

import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "./db";

const rows = (r: any) => (r.rows ?? r) as any[];

/** Charged (from signed visits' work items) minus paid, per patient. */
export async function balances(patientIds?: number[]) {
  const db = await getDb();
  const filter = patientIds?.length ? sql`where p.id in (${sql.join(patientIds.map((i) => sql`${i}`), sql`, `)})` : sql``;
  const r = await db.execute(sql`
    select p.id, p.name, p.phone, p.op_no as "opNo",
      coalesce((select sum((w->>'fee')::int) from visits v, jsonb_array_elements(v.work) w where v.patient_id = p.id and v.status = 'signed'), 0)::int as charged,
      coalesce((select sum(amount) from payments where patient_id = p.id), 0)::int as paid,
      (select max(v.signed_at) from visits v where v.patient_id = p.id and v.status = 'signed') as "lastVisit"
    from patients p ${filter}`);
  return rows(r).map((x) => ({ ...x, due: x.charged - x.paid })) as { id: number; name: string; phone: string; opNo: string | null; charged: number; paid: number; due: number; lastVisit: string | null }[];
}

export async function balanceOf(patientId: number) {
  return (await balances([patientId]))[0] ?? { charged: 0, paid: 0, due: 0 };
}

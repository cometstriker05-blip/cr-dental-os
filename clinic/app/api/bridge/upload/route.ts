import { timingSafeEqual } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db";
import { todayIso } from "@/lib/time";

/**
 * The X-ray PC bridge posts each new image here. It goes to the patient in the chair
 * (or, failing that, the patient who arrived most recently today).
 */
export async function POST(req: Request) {
  const key = process.env.BRIDGE_KEY ?? "";
  const got = req.headers.get("x-bridge-key") ?? "";
  if (!key || got.length !== key.length || !timingSafeEqual(Buffer.from(got), Buffer.from(key))) return new Response("Forbidden", { status: 403 });
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || !file.type.startsWith("image/") || file.size > 15_000_000) return new Response("Send one image under 15 MB as 'file'", { status: 400 });

  const db = await getDb();
  const [a] = await db.select().from(s.appointments)
    .where(and(eq(s.appointments.date, todayIso()), inArray(s.appointments.status, ["in_chair", "arrived"])))
    .orderBy(desc(s.appointments.status), desc(s.appointments.arrivedAt)).limit(1);
  if (!a) return new Response("No patient is in the chair or waiting", { status: 409 });
  const [v] = await db.select({ id: s.visits.id }).from(s.visits).where(eq(s.visits.appointmentId, a.id)).orderBy(desc(s.visits.id)).limit(1);
  const label = String(form.get("label") || "X-ray") + " · from X-ray PC";
  await db.insert(s.images).values({ patientId: a.patientId, visitId: v?.id ?? null, label, source: "xray-pc", mime: file.type, data: Buffer.from(await file.arrayBuffer()) });
  return Response.json({ ok: true, patientId: a.patientId });
}

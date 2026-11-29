import "server-only";
import { getDb, schema as s } from "./db";
import { slotsFor } from "./time";

export async function getClinic() {
  const db = await getDb();
  const [c] = await db.select().from(s.clinic).limit(1);
  return { ...c, slots: slotsFor(c.openTimes, c.slotMinutes) };
}

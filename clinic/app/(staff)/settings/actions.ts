"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";

const ok = (msg = "Saved") => { revalidatePath("/", "layout"); return { ok: true as const, msg }; };
const admin = () => requireSession("admin");

export async function saveClinic(f: { name: string; address: string; phone: string; emergencyPhone: string; gstin: string; openTimes: string; slotMinutes: number }) {
  await admin();
  if (!f.name.trim() || !f.address.trim()) return { ok: false as const, error: "Name and address print on every prescription; fill both." };
  if (!/\b\d{6}\b/.test(f.address)) return { ok: false as const, error: "Add the PIN code to the address. Prescriptions must show it." };
  if (!/^\d{2}:\d{2}-\d{2}:\d{2}(,\s*\d{2}:\d{2}-\d{2}:\d{2})*$/.test(f.openTimes.trim())) return { ok: false as const, error: "Write opening hours like 09:30-13:00, 16:00-20:30" };
  const db = await getDb();
  await db.update(s.clinic).set({ ...f, gstin: f.gstin.trim() || null, openTimes: f.openTimes.replace(/\s/g, ""), slotMinutes: Math.max(10, Math.min(120, f.slotMinutes || 30)) }).where(eq(s.clinic.id, 1));
  return ok();
}

export async function saveDoctor(id: number | null, f: { name: string; qualifications: string; regNo: string }) {
  await admin();
  if (!f.name.trim() || !f.qualifications.trim() || !f.regNo.trim()) return { ok: false as const, error: "Name, qualifications and registration number are all required on prescriptions." };
  const db = await getDb();
  if (id) await db.update(s.doctors).set(f).where(eq(s.doctors.id, id));
  else await db.insert(s.doctors).values(f);
  return ok();
}

export async function saveFees(rows: { id?: number; name: string; fee: number }[]) {
  await admin();
  const db = await getDb();
  const keep = rows.filter((r) => r.name.trim());
  await db.delete(s.procedures);
  if (keep.length) await db.insert(s.procedures).values(keep.map((r) => ({ name: r.name.trim(), fee: Math.max(0, Math.round(r.fee || 0)) })));
  return ok("Fee list saved");
}

export async function saveMedicines(rows: { name: string; short: string; dose: string; days: string; group: string | null }[]) {
  await admin();
  const db = await getDb();
  const keep = rows.filter((r) => r.name.trim());
  await db.delete(s.medicines);
  if (keep.length) await db.insert(s.medicines).values(keep.map((r) => ({ ...r, name: r.name.trim(), short: r.short.trim() || r.name.trim().split(/\s+/)[1]?.toLowerCase() || "x", group: r.group || null })));
  return ok("Medicines saved");
}

export async function addStaff(f: { name: string; email: string; role: "reception" | "doctor" | "admin"; password: string; doctorId: number | null }) {
  await admin();
  const email = f.email.trim().toLowerCase();
  if (!f.name.trim() || !/^\S+@\S+\.\S+$/.test(email)) return { ok: false as const, error: "Enter a name and a valid email." };
  if (f.password.length < 8) return { ok: false as const, error: "Use a password of at least 8 characters." };
  const db = await getDb();
  const [dupe] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email));
  if (dupe) return { ok: false as const, error: "Someone already signs in with that email." };
  await db.insert(s.users).values({ name: f.name.trim(), email, role: f.role, passwordHash: await bcrypt.hash(f.password, 10), doctorId: f.role === "doctor" ? f.doctorId : null });
  return ok("Added. Give them the email and password you chose");
}

export async function removeStaff(id: number) {
  const me = await admin();
  if (me.uid === id) return { ok: false as const, error: "You can't remove yourself." };
  const db = await getDb();
  await db.delete(s.users).where(eq(s.users.id, id));
  return ok("Removed");
}

export async function changePassword(current: string, next: string) {
  const me = await requireSession();
  if (next.length < 8) return { ok: false as const, error: "Use at least 8 characters." };
  const db = await getDb();
  const [u] = await db.select().from(s.users).where(eq(s.users.id, me.uid));
  if (!u || !(await bcrypt.compare(current, u.passwordHash))) return { ok: false as const, error: "Your current password is wrong." };
  await db.update(s.users).set({ passwordHash: await bcrypt.hash(next, 10) }).where(eq(s.users.id, me.uid));
  return { ok: true as const, msg: "Password changed" };
}

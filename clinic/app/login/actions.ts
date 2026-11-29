"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, schema as s } from "@/lib/db";
import { COOKIE, sign } from "@/lib/session";

export async function signIn(_: unknown, form: FormData): Promise<{ error?: string }> {
  const email = String(form.get("email") || "").trim().toLowerCase();
  const password = String(form.get("password") || "");
  const db = await getDb();
  const [u] = await db.select().from(s.users).where(eq(s.users.email, email)).limit(1);
  if (!u || !(await bcrypt.compare(password, u.passwordHash))) return { error: "That email and password don't match." };
  const token = await sign({ uid: u.id, name: u.name, role: u.role, doctorId: u.doctorId });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 14 * 86400 });
  redirect(u.role === "doctor" ? "/queue" : "/today");
}

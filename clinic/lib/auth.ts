import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE, verify, type Session } from "./session";

export async function getSession(): Promise<Session | null> {
  return verify((await cookies()).get(COOKIE)?.value);
}

export async function requireSession(...roles: Session["role"][]): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (roles.length && !roles.includes(s.role) && s.role !== "admin") redirect(homeFor(s));
  return s;
}

export function homeFor(s: Session): string {
  return s.role === "doctor" ? "/queue" : "/today";
}

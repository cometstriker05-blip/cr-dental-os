import { jwtVerify, SignJWT } from "jose";

export type Session = { uid: number; name: string; role: "admin" | "reception" | "doctor"; doctorId: number | null };
export const COOKIE = "dos_session";

function key() {
  const s = process.env.SESSION_SECRET || (process.env.NODE_ENV === "production" ? "" : "local-dev-only-secret-change-me");
  if (!s) throw new Error("SESSION_SECRET is not set");
  return new TextEncoder().encode(s);
}

export async function sign(s: Session): Promise<string> {
  return new SignJWT({ ...s }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("14d").sign(key());
}

export async function verify(token?: string): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return { uid: payload.uid as number, name: payload.name as string, role: payload.role as Session["role"], doctorId: (payload.doctorId as number) ?? null };
  } catch {
    return null;
  }
}

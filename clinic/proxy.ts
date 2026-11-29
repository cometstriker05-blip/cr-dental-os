import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, verify } from "./lib/session";

const PUBLIC = [/^\/login/, /^\/f\//, /^\/d\//, /^\/api\/(wa|bridge|cron)\//, /^\/_next\//, /^\/favicon/, /^\/icon/, /^\/manifest/];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  const s = await verify(req.cookies.get(COOKIE)?.value);
  if (!s) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };

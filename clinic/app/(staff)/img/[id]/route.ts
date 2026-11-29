import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { getDb, schema as s } from "@/lib/db";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return new Response("Not signed in", { status: 401 });
  const db = await getDb();
  const [img] = await db.select().from(s.images).where(eq(s.images.id, Number((await params).id)));
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(img.data), { headers: { "Content-Type": img.mime, "Cache-Control": "private, max-age=86400" } });
}

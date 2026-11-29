import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db";
import { handleButton } from "@/lib/notify";
import { recordIncoming } from "@/lib/wa";

/** Meta calls GET once to verify the webhook, then POSTs messages and delivery updates. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get("hub.mode") === "subscribe" && process.env.WA_VERIFY_TOKEN && u.searchParams.get("hub.verify_token") === process.env.WA_VERIFY_TOKEN) {
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.WA_APP_SECRET;
  if (!secret) return new Response("Webhook not configured", { status: 503 });
  const sig = req.headers.get("x-hub-signature-256") ?? "";
  const want = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return new Response("Bad signature", { status: 401 });

  const body = JSON.parse(raw);
  const db = await getDb();
  for (const entry of body.entry ?? []) for (const ch of entry.changes ?? []) {
    const v = ch.value ?? {};
    for (const st of v.statuses ?? []) {
      const status = ["sent", "delivered", "read", "failed"].includes(st.status) ? st.status : null;
      if (status) await db.update(s.messages).set({ status, error: st.errors?.[0]?.title ?? null }).where(eq(s.messages.waId, st.id));
    }
    for (const m of v.messages ?? []) {
      const phone = String(m.from ?? "").replace(/^91/, "").slice(-10);
      if (m.type === "interactive" && m.interactive?.button_reply) await handleButton(phone, m.interactive.button_reply.id, m.interactive.button_reply.title);
      else if (m.type === "button" && m.button) await handleButton(phone, m.button.payload, m.button.text);
      else await recordIncoming(phone, m.text?.body ?? `[${m.type}]`, m.id);
    }
  }
  return new Response("OK");
}

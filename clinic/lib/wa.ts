import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "./db";
import type { WaButton } from "./db/schema";

/**
 * Sending to a patient's WhatsApp.
 *
 * With WA_TOKEN and WA_PHONE_NUMBER_ID set, messages go through Meta's Cloud API.
 * Without them they are only stored and shown in the WhatsApp screen (simulator),
 * so the whole flow can be demonstrated with no Meta account.
 *
 * Outside WhatsApp's 24-hour reply window, Meta only delivers pre-approved
 * templates. Each message here names the template to use in that case; the
 * templates are created once with `npm run wa:templates`.
 */
export const live = () => Boolean(process.env.WA_TOKEN && process.env.WA_PHONE_NUMBER_ID);
const GRAPH = "https://graph.facebook.com/v23.0";

export type Outgoing = {
  patientId: number | null;
  phone: string; // 10 digits
  body: string;
  link?: { url: string; label: string };
  buttons?: WaButton[];
  doc?: { url: string; name: string };
  context?: Record<string, unknown>;
  template?: { name: string; params: string[]; urlSuffix?: string; buttonPayloads?: string[] };
};

export function appUrl(path = ""): string {
  const base = (process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3200")).replace(/\/$/, "");
  return base + path;
}

export async function send(m: Outgoing): Promise<void> {
  const db = await getDb();
  const [row] = await db.insert(s.messages).values({
    patientId: m.patientId, phone: m.phone, direction: "out", body: m.body,
    link: m.link?.url ?? null, buttons: m.buttons ?? null, docName: m.doc?.name ?? null, docUrl: m.doc?.url ?? null,
    context: { ...(m.context ?? {}), linkLabel: m.link?.label }, status: live() ? "sending" : "simulated",
  }).returning();
  if (!live()) return;

  try {
    const inWindow = await repliedWithin24h(m.phone);
    const payloads = inWindow || !m.template ? sessionPayloads(m) : [templatePayload(m)];
    let waId: string | null = null;
    for (const p of payloads) waId = await post({ messaging_product: "whatsapp", to: "91" + m.phone, ...p });
    await db.update(s.messages).set({ status: "sent", waId }).where(eq(s.messages.id, row.id));
  } catch (e: any) {
    await db.update(s.messages).set({ status: "failed", error: String(e?.message ?? e).slice(0, 500) }).where(eq(s.messages.id, row.id));
  }
}

async function repliedWithin24h(phone: string): Promise<boolean> {
  const db = await getDb();
  const [last] = await db.select({ at: s.messages.createdAt }).from(s.messages)
    .where(and(eq(s.messages.phone, phone), eq(s.messages.direction, "in"))).orderBy(desc(s.messages.createdAt)).limit(1);
  return !!last && Date.now() - new Date(last.at).getTime() < 23.5 * 3600 * 1000;
}

function sessionPayloads(m: Outgoing): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  if (m.doc) out.push({ type: "document", document: { link: absolute(m.doc.url), filename: m.doc.name, caption: m.body.slice(0, 1000) } });
  else if (m.buttons?.length) out.push({ type: "interactive", interactive: { type: "button", body: { text: m.body }, action: { buttons: m.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) } } });
  else if (m.link) out.push({ type: "interactive", interactive: { type: "cta_url", body: { text: m.body }, action: { name: "cta_url", parameters: { display_text: m.link.label.slice(0, 20), url: absolute(m.link.url) } } } });
  else out.push({ type: "text", text: { body: m.body, preview_url: false } });
  return out;
}

function templatePayload(m: Outgoing): Record<string, unknown> {
  const t = m.template!;
  const components: Record<string, unknown>[] = [];
  if (m.doc) components.push({ type: "header", parameters: [{ type: "document", document: { link: absolute(m.doc.url), filename: m.doc.name } }] });
  components.push({ type: "body", parameters: t.params.map((text) => ({ type: "text", text })) });
  if (t.urlSuffix) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: t.urlSuffix }] });
  t.buttonPayloads?.forEach((payload, i) => components.push({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload }] }));
  return { type: "template", template: { name: t.name, language: { code: "en" }, components } };
}

function absolute(u: string) {
  return u.startsWith("http") ? u : appUrl(u);
}

async function post(body: Record<string, unknown>): Promise<string | null> {
  const r = await fetch(`${GRAPH}/${process.env.WA_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `WhatsApp returned ${r.status}`);
  return j?.messages?.[0]?.id ?? null;
}

/** A message the patient sent (from the webhook, or tapped in the simulator). */
export async function recordIncoming(phone: string, body: string, waId?: string) {
  const db = await getDb();
  const [p] = await db.select({ id: s.patients.id }).from(s.patients).where(eq(s.patients.phone, phone)).orderBy(desc(s.patients.id)).limit(1);
  await db.insert(s.messages).values({ patientId: p?.id ?? null, phone, direction: "in", body, waId: waId ?? null, status: live() ? "received" : "simulated" });
}

export async function recordEvent(patientId: number | null, phone: string, body: string) {
  const db = await getDb();
  await db.insert(s.messages).values({ patientId, phone, direction: "event", body, status: "event" });
}

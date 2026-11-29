import "server-only";
import { GoogleAuth } from "google-auth-library";

/**
 * Gemini on Vertex AI, in India (asia-south1) by default. Needs GOOGLE_CLOUD_PROJECT and
 * GOOGLE_SERVICE_ACCOUNT_JSON; without them AI features say they're off instead of failing.
 */
export const aiReady = () => Boolean(process.env.GOOGLE_CLOUD_PROJECT && process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.includes("private_key"));

let auth: GoogleAuth | null = null;
async function accessToken(): Promise<string> {
  auth ??= new GoogleAuth({ credentials: JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON!), scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  const t = await auth.getAccessToken();
  if (!t) throw new Error("Couldn't sign in to Google Cloud");
  return t;
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

export async function generate(opts: { system: string; parts: Part[]; schema?: object; temperature?: number; maxTokens?: number }): Promise<string> {
  if (!aiReady()) throw new Error("AI isn't connected");
  const loc = process.env.VERTEX_LOCATION || "asia-south1";
  const models = (process.env.VERTEX_MODEL || "gemini-3.5-flash,gemini-3.5-flash-lite").split(",").map((m) => m.trim());
  const host = loc === "global" ? "aiplatform.googleapis.com" : `${loc}-aiplatform.googleapis.com`;
  const token = await accessToken();
  let last = "";
  for (const model of models) {
    for (const wait of [0, 1500, 4000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const r = await fetch(`https://${host}/v1/projects/${process.env.GOOGLE_CLOUD_PROJECT}/locations/${loc}/publishers/google/models/${model}:generateContent`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: opts.system }] },
          contents: [{ role: "user", parts: opts.parts }],
          generationConfig: {
            temperature: opts.temperature ?? 0.1, maxOutputTokens: opts.maxTokens ?? 4096,
            ...(opts.schema ? { responseMimeType: "application/json", responseSchema: opts.schema } : {}),
          },
        }),
      });
      if (r.status === 429 || r.status === 503) { last = "busy"; continue; }
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) { last = j?.error?.message || `AI returned ${r.status}`; break; }
      const text = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
      if (!text) { last = "empty answer"; break; }
      return text;
    }
  }
  throw new Error(last === "busy" ? "The AI service is busy. Try again in a moment." : last);
}

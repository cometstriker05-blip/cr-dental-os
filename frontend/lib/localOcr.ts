/**
 * In-browser handwriting recognition — no API key, no server, works offline
 * after the first load (the WASM + language data are cached by the browser).
 *
 * Used automatically when no AI key is configured.
 *
 * The writing surface is divided into four labelled bands (name, phone, age &
 * sex, reason), and each is recognised on its own, restricted to the alphabet
 * that band can legally contain. Constraining the alphabet removes the entire
 * class of letter/digit confusions (O->0, l->1, S->5) that otherwise makes a
 * reading untrustworthy — and a wrong phone number is the one error a clinic
 * really pays for.
 *
 * Reading the whole image in one pass and then guessing which line was which
 * field (the previous approach) threw that structure away: it left the name to
 * a "mostly letters" heuristic that turned HELLO into "He Lig".
 *
 * IMPORTANT: Tesseract's `eng` model is trained on *printed* text. Banding and
 * preprocessing raise the hit rate a lot, but offline reading will never match
 * the AI path. Results always go through human review — this is a reading aid,
 * not an oracle.
 */

export type LocalOcrResult = {
  full_name: string | null;
  phone: string | null;
  age: number | null;
  gender: string | null;
  chief_complaint: string | null;
  extraction_notes: string | null;
  engine: "offline";
};

// The four bands, as fractions of canvas height. These must stay in step with
// the guide labels in app/scribble/page.tsx, which are four equal flex rows.
const BANDS = {
  name: { from: 0.0, to: 0.25 },
  phone: { from: 0.25, to: 0.5 },
  age: { from: 0.5, to: 0.75 },
  reason: { from: 0.75, to: 1.0 },
} as const;

// Handwriting drifts over the guide lines; tall letters and descenders get
// clipped at an exact boundary, and a clipped glyph reads worse than a
// neighbouring stray mark.
const BAND_PAD = 0.03;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function cropBand(src: HTMLCanvasElement, from: number, to: number): HTMLCanvasElement {
  const top = Math.max(0, from - BAND_PAD);
  const bottom = Math.min(1, to + BAND_PAD);
  const out = document.createElement("canvas");
  const y = Math.floor(src.height * top);
  const h = Math.max(1, Math.floor(src.height * (bottom - top)));
  out.width = src.width;
  out.height = h;
  const ctx = out.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, y, src.width, h, 0, 0, src.width, h);
  }
  return out;
}

/**
 * Upscale, then hard-threshold to pure black on white.
 *
 * Stylus strokes are thin and heavily anti-aliased; the grey halo around every
 * edge is exactly the sort of noise a print-trained classifier trips over.
 * Enlarging first gives the threshold more pixels to work with, so strokes come
 * out solid rather than speckled.
 */
function preprocess(src: HTMLCanvasElement, minHeight = 260): HTMLCanvasElement {
  const factor = Math.max(1, Math.min(4, minHeight / Math.max(1, src.height)));
  const out = document.createElement("canvas");
  out.width = Math.round(src.width * factor);
  out.height = Math.round(src.height * factor);
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return src;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0, out.width, out.height);

  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum < 176 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

function hasInk(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum < 200) return true;
  }
  return false;
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Picks the most plausible Indian mobile number out of a blob of digits. */
function bestPhone(candidates: string[]): string | null {
  const tens = candidates.filter((d) => d.length === 10 && /^[6-9]/.test(d));
  if (tens.length) return tens[0];
  const anyTen = candidates.filter((d) => d.length === 10);
  if (anyTen.length) return anyTen[0];
  return candidates.slice().sort((a, b) => b.length - a.length)[0] || null;
}

/**
 * Sex out of the age band.
 *
 * The obvious `\b[MF]\b` fails on the compressed form people actually write:
 * in "32YM" the Y and M are both word characters, so there is no boundary for
 * it to match and both age and sex silently came back null. Working from the
 * letters alone sidesteps boundaries entirely.
 */
function parseSex(raw: string): string | null {
  const letters = raw.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!letters) return null;
  if (letters.includes("FEMALE")) return "Female"; // before MALE — it contains it
  if (letters.includes("MALE")) return "Male";
  const rest = letters.replace(/^Y(?:RS?|EARS?)?/, "").replace(/Y(?:RS?|EARS?)?$/, "");
  if (rest.includes("F")) return "Female";
  if (rest.includes("M")) return "Male";
  return null;
}

/** Age out of the age band. The band holds only age and sex, so any 1-3 digit run is the age. */
function parseAge(raw: string): number | null {
  const m = raw.match(/\d{1,3}/);
  if (!m) return null;
  const n = Number(m[0]);
  return n >= 1 && n <= 120 ? n : null;
}

export async function recognizeLocally(canvas: HTMLCanvasElement): Promise<LocalOcrResult> {
  // Imported lazily so the worker never lands in the initial bundle and never
  // runs during SSR.
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("eng");

  const notes: string[] = [];
  const read: Record<keyof typeof BANDS, string> = { name: "", phone: "", age: "", reason: "" };

  try {
    for (const key of Object.keys(BANDS) as (keyof typeof BANDS)[]) {
      const band = cropBand(canvas, BANDS[key].from, BANDS[key].to);
      if (!hasInk(band)) continue;

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_LINE,
        tessedit_char_whitelist:
          key === "phone"
            ? "0123456789"
            : key === "age"
              ? `0123456789${LETTERS} `
              : key === "name"
                ? `${LETTERS} .`
                : "", // reason is free text
      });
      const r = await worker.recognize(preprocess(band));
      read[key] = (r.data.text || "").replace(/\s+/g, " ").trim();
    }
  } finally {
    await worker.terminate();
  }

  // ---- phone
  const digitRuns = read.phone.match(/\d+/g) || [];
  const candidate = bestPhone([read.phone.replace(/\D/g, ""), ...digitRuns].filter(Boolean));
  const plausible = !!candidate && candidate.length === 10 && /^[6-9]/.test(candidate);
  // Only hand back a number we actually believe. Pre-filling a read we know is
  // wrong is worse than an empty field — it invites someone to save it.
  const phone = plausible ? candidate : null;
  if (!candidate) {
    notes.push("Couldn't read the phone number — please type it.");
  } else if (!plausible) {
    notes.push(`Couldn't read the phone reliably (saw "${candidate}") — please type it.`);
  }

  // ---- name
  const cleanedName = read.name.replace(/[^A-Za-z .]/g, " ").replace(/\s+/g, " ").trim();
  const full_name = cleanedName.length >= 2 ? titleCase(cleanedName) : null;
  if (!full_name) notes.push("Couldn't read the name — please type it.");

  // ---- age & sex
  const age = parseAge(read.age);
  const gender = parseSex(read.age);

  // ---- reason
  const cleanedReason = read.reason.replace(/[^A-Za-z /\-.]/g, " ").replace(/\s+/g, " ").trim();
  const chief_complaint = cleanedReason.length >= 2 ? cleanedReason : null;

  notes.push("Read on this device without AI — always check the details before saving.");

  return {
    full_name,
    phone,
    age,
    gender,
    chief_complaint,
    extraction_notes: notes.join(" "),
    engine: "offline",
  };
}

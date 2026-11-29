/** Flags a prescribed medicine that clashes with the patient's recorded alerts. */
export type Med = { name: string; short: string; group: string | null };

const RULES: { alert: RegExp; group?: string; drug?: RegExp; why: string }[] = [
  { alert: /penicillin|amoxi/i, group: "penicillin", drug: /amoxi|ampi|penicillin|augmentin|clavul/i, why: "recorded penicillin allergy" },
  { alert: /nsaid|ibuprofen|aspirin|diclofenac|aceclofenac/i, group: "nsaid", drug: /ibuprofen|diclofenac|aceclofenac|ketorolac|aspirin|naproxen/i, why: "recorded allergy to pain killers (NSAIDs)" },
  { alert: /blood thinner|warfarin|clopidogrel|aspirin/i, group: "nsaid", drug: /ibuprofen|diclofenac|aceclofenac|ketorolac|aspirin|naproxen/i, why: "patient is on blood thinners (bleeding risk with NSAIDs)" },
  { alert: /pregnan/i, group: "nsaid", drug: /ibuprofen|diclofenac|aceclofenac|ketorolac|aspirin|naproxen/i, why: "patient is pregnant (avoid NSAIDs)" },
  { alert: /pregnan/i, drug: /metronidazole/i, why: "patient is pregnant (check metronidazole)" },
  { alert: /asthma/i, group: "nsaid", drug: /ibuprofen|diclofenac|aceclofenac|ketorolac|aspirin|naproxen/i, why: "patient has asthma (NSAIDs can trigger attacks)" },
];

export function clashes(alerts: string[], drugs: string[], meds: Med[]): { drug: string; why: string }[] {
  const out: { drug: string; why: string }[] = [];
  for (const d of drugs) {
    if (!d.trim()) continue;
    const med = meds.find((m) => m.name === d || m.short.toLowerCase() === d.toLowerCase());
    for (const r of RULES) {
      if (!alerts.some((a) => r.alert.test(a))) continue;
      if ((r.group && med?.group === r.group) || (r.drug && r.drug.test(d))) { out.push({ drug: d, why: r.why }); break; }
    }
    // Any free-text allergy that names the drug directly.
    for (const a of alerts) {
      const m = a.match(/allergic to (.+)/i);
      if (m && d.toLowerCase().includes(m[1].trim().toLowerCase().split(/\s+/)[0]) && !out.some((o) => o.drug === d)) out.push({ drug: d, why: a.toLowerCase() });
    }
  }
  return out;
}

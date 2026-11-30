/** The medicines a dental clinic prescribes most, with their usual dosing. */
export type RxLine = { drug: string; dose?: string; when?: string; days?: string };

export const FAVOURITES: (RxLine & { short: string; avoid?: RegExp; why?: string })[] = [
  { short: "Amoxicillin 500", drug: "Cap. Amoxicillin 500 mg", dose: "1 cap", when: "1-1-1 after food", days: "5", avoid: /penicillin|amoxi/i, why: "penicillin allergy" },
  { short: "Augmentin 625", drug: "Tab. Amoxicillin + Clavulanic acid 625 mg", dose: "1 tab", when: "1-0-1 after food", days: "5", avoid: /penicillin|amoxi/i, why: "penicillin allergy" },
  { short: "Azithromycin 500", drug: "Tab. Azithromycin 500 mg", dose: "1 tab", when: "1-0-0", days: "3" },
  { short: "Metronidazole 400", drug: "Tab. Metronidazole 400 mg", dose: "1 tab", when: "1-1-1 after food", days: "5" },
  { short: "Ibuprofen 400", drug: "Tab. Ibuprofen 400 mg", dose: "1 tab", when: "1-0-1 after food", days: "3", avoid: /nsaid|ibuprofen|aspirin|asthma|ulcer|pregnan/i, why: "NSAID caution" },
  { short: "Aceclofenac + PCM", drug: "Tab. Aceclofenac 100 mg + Paracetamol 325 mg", dose: "1 tab", when: "1-0-1 after food", days: "3", avoid: /nsaid|aceclofenac|asthma|ulcer|pregnan/i, why: "NSAID caution" },
  { short: "Paracetamol 650", drug: "Tab. Paracetamol 650 mg", dose: "1 tab", when: "SOS for pain", days: "3" },
  { short: "Pantoprazole 40", drug: "Tab. Pantoprazole 40 mg", dose: "1 tab", when: "1-0-0 before breakfast", days: "5" },
  { short: "Chlorhexidine rinse", drug: "Chlorhexidine 0.2% mouthwash", dose: "10 ml", when: "Rinse 1-0-1", days: "7" },
];

/** A warning when a medicine clashes with what the patient told us. */
export function clash(drug: string, alerts: string): string | null {
  if (!drug || !alerts) return null;
  for (const f of FAVOURITES) {
    if (f.avoid && f.avoid.test(alerts) && (drug.toLowerCase().includes(f.short.split(" ")[0].toLowerCase()))) {
      return `Check: ${f.why}`;
    }
  }
  if (/penicillin/i.test(alerts) && /amox|penicil|augmentin|clavul/i.test(drug)) return "Check: penicillin allergy";
  const m = alerts.match(/allergic to ([a-z\s-]+)/i);
  if (m && drug.toLowerCase().includes(m[1].trim().toLowerCase())) return `Check: allergic to ${m[1].trim()}`;
  return null;
}

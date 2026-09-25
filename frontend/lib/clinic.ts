/**
 * Clinic profile (letterhead details) — loaded once after sign-in by NavShell
 * and read synchronously by the print helpers. Defaults keep printouts correct
 * even before the profile has loaded.
 */
export type ClinicProfile = {
  clinic_name: string;
  tagline?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  gstin?: string | null;
  lead_doctor?: string | null;
  invoice_footer?: string | null;
  prescription_footer?: string | null;
  working_hours?: string | null;
};

export const DEFAULT_CLINIC: ClinicProfile = {
  clinic_name: "CR Dental Care",
  tagline: "Oral & Maxillofacial Prosthodontics & Implantology",
  address: "Alapakkam · Nolambur, Chennai",
  phone: "+91 98416 30787",
  website: "www.crdentalcare.in",
  lead_doctor: "Dr. C. Vijai Krishnan, MDS",
};

let current: ClinicProfile = DEFAULT_CLINIC;
const listeners = new Set<(p: ClinicProfile) => void>();

export function getClinic(): ClinicProfile {
  return current;
}

export function setClinic(profile: ClinicProfile) {
  current = { ...DEFAULT_CLINIC, ...Object.fromEntries(Object.entries(profile).filter(([, v]) => v != null)) } as ClinicProfile;
  listeners.forEach((fn) => fn(current));
}

export function onClinicChange(fn: (p: ClinicProfile) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

"use client";

import { useEffect, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { API_BASE, rememberedClinic } from "@/lib/api";

type Letterhead = { clinic_name?: string; tagline?: string | null; lead_doctor?: string | null; address?: string | null };

/**
 * Frame for sign-in, password reset and first-login screens: the Dental OS
 * mark, the clinic's own name, one quiet card, and the practice's details
 * underneath (from Settings -> Letterhead, so every clinic sees its own).
 */
export default function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [clinic, setClinic] = useState<Letterhead | null>(null);

  useEffect(() => {
    // Only the clinic this device signed in to before (or one named in the link):
    // the shared sign-in page never shows one clinic's details to another.
    const slug = new URLSearchParams(window.location.search).get("clinic") || rememberedClinic()?.slug;
    if (!slug) return;
    fetch(`${API_BASE}/clinic/public?clinic=${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : null)).then(setClinic).catch(() => {});
  }, []);

  const name = clinic?.clinic_name && clinic.clinic_name !== "Your clinic" ? clinic.clinic_name : "Dental OS";
  const credit = [clinic?.lead_doctor, clinic?.tagline].filter(Boolean).join(" · ");

  return (
    <div className="min-h-screen flex flex-col bg-paper px-4">
      <main className="flex-1 flex flex-col items-center justify-center py-12">
        <div className="w-full max-w-[380px]">
          <div className="flex flex-col items-center text-center mb-7">
            <LogoMark size={40} />
            <p className="mt-3 text-sm font-semibold text-ink">{name}</p>
          </div>
          <div className="bg-surface border border-line rounded-xl shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-12px_rgb(0_0_0/0.08)] px-6 py-7 sm:px-8">
            <h1 className="text-lg font-semibold tracking-[-0.012em] text-ink">{title}</h1>
            {subtitle && <p className="text-sm text-muted mt-1">{subtitle}</p>}
            <div className="mt-6">{children}</div>
          </div>
        </div>
      </main>
      <footer className="pb-6 text-center text-xs text-faint space-y-0.5">
        {credit && <p>{credit}</p>}
        {clinic?.address && <p>{clinic.address}</p>}
        {name !== "Dental OS" && <p className="pt-1">Dental OS</p>}
      </footer>
    </div>
  );
}

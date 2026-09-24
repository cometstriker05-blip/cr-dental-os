import { Logo } from "@/components/Logo";

/** Split-screen frame shared by sign-in, password reset and first-login screens. */
export default function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex bg-paper">
      <div className="hidden lg:flex lg:w-1/2 bg-brandDark flex-col justify-between px-14 py-12">
        <Logo size={32} subtitle="Chennai" />
        <div>
          <h2 className="text-4xl font-serif font-semibold text-white tracking-tight leading-tight mb-4">
            Precision care,<br />beautifully organised.
          </h2>
          <p className="text-white/50 text-sm max-w-sm">
            The practice OS for CR Dental Care — appointments, patients, implant &amp; prosthodontic
            treatment plans, billing and recalls across both Chennai clinics.
          </p>
        </div>
        <div className="text-xs text-white/30 space-y-0.5">
          <p>Dr. C. Vijai Krishnan, MDS — Prosthodontist &amp; Implantologist</p>
          <p>Alapakkam · Nolambur · www.crdentalcare.in</p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-6 lg:hidden">
            <Logo size={30} textClassName="text-ink" />
          </div>
          <h1 className="text-2xl font-serif font-semibold text-ink tracking-tight mb-1">{title}</h1>
          {subtitle && <p className="text-sm text-muted mb-8">{subtitle}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}

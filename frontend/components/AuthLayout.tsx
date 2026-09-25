import { LogoMark } from "@/components/Logo";

/**
 * Frame for sign-in, password reset and first-login screens: the clinic's mark,
 * one quiet card, and the practice's own details underneath. No slogans.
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
  return (
    <div className="min-h-screen flex flex-col bg-paper px-4">
      <main className="flex-1 flex flex-col items-center justify-center py-12">
        <div className="w-full max-w-[380px]">
          <div className="flex flex-col items-center text-center mb-7">
            <LogoMark size={40} />
            <p className="mt-3 text-sm font-semibold text-ink">CR Dental Care</p>
          </div>
          <div className="bg-surface border border-line rounded-xl shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-12px_rgb(0_0_0/0.08)] px-6 py-7 sm:px-8">
            <h1 className="text-lg font-semibold tracking-[-0.012em] text-ink">{title}</h1>
            {subtitle && <p className="text-sm text-muted mt-1">{subtitle}</p>}
            <div className="mt-6">{children}</div>
          </div>
        </div>
      </main>
      <footer className="pb-6 text-center text-xs text-faint space-y-0.5">
        <p>Dr. C. Vijai Krishnan, MDS · Prosthodontist &amp; Implantologist</p>
        <p>Alapakkam · Nolambur · Chennai</p>
      </footer>
    </div>
  );
}

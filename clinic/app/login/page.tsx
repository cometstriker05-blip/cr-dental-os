import { redirect } from "next/navigation";
import { getSession, homeFor } from "@/lib/auth";
import { LogoMark } from "@/components/Logo";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in" };

export default async function Login() {
  const s = await getSession();
  if (s) redirect(homeFor(s));
  const demo = !process.env.DATABASE_URL || process.env.SHOW_DEMO_LOGINS === "true";
  return (
    <div className="min-h-dvh grid place-items-center px-4 py-10">
      <div className="w-full max-w-[380px]">
        <div className="flex items-center gap-2.5 mb-8">
          <LogoMark size={32} />
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Dental OS</span>
        </div>
        <h1 className="text-[22px] font-semibold tracking-[-0.015em]">Sign in</h1>
        <p className="text-sm text-muted mt-1 mb-6">Use the email your clinic set up for you.</p>
        <LoginForm demo={demo} />
      </div>
    </div>
  );
}

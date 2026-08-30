"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, setToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/Logo";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setSlow(false);
    // The API is a serverless function; the first sign-in of the day waits on a
    // cold start. Say so rather than leaving a silent spinner.
    const slowTimer = setTimeout(() => setSlow(true), 4000);
    try {
      const res = await api.login(email, password);
      setToken(res.access_token);
      router.replace("/");
    } catch (err: any) {
      setError(err.message || "Login failed");
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
      setLoading(false);
    }
  }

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

      <div className="flex-1 flex items-center justify-center px-4">
        <div className="w-full max-w-sm">
          <div className="mb-6 lg:hidden">
            <Logo size={30} textClassName="text-ink" />
          </div>
          <p className="text-2xl font-serif font-semibold text-ink tracking-tight mb-1">Welcome back</p>
          <p className="text-sm text-muted mb-8">Sign in to the CR Dental Care console</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label>Email</Label>
              <Input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <Label>Password</Label>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-16"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-muted hover:text-ink"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>
            {error && <p className="text-sm text-danger">{error}</p>}
            <Button type="submit" disabled={loading} className="w-full" size="lg">
              {loading ? "Signing in..." : "Sign in"}
            </Button>
            {slow && (
              <p className="text-xs text-muted text-center">
                Waking the server — this can take a few seconds the first time.
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

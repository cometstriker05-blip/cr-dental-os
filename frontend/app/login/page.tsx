"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, rememberClinic, setToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import AuthLayout from "@/components/AuthLayout";
import PasswordField from "@/components/PasswordField";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
      const res = await api.login(email.trim(), password);
      setToken(res.access_token);
      rememberClinic(res.clinic);
      router.replace(res.user?.must_change_password ? "/change-password" : "/");
    } catch (err: any) {
      setError(err.message || "Sign in failed");
    } finally {
      clearTimeout(slowTimer);
      setSlow(false);
      setLoading(false);
    }
  }

  return (
    <AuthLayout title="Sign in" subtitle="Use the email your clinic admin set up for you.">
      {params.get("expired") && !error && (
        <p className="text-sm text-ink bg-clinical/10 border border-clinical/20 rounded-md px-3 py-2 mb-4">
          Your session ended. Please sign in again.
        </p>
      )}
      {params.get("reset") && !error && (
        <p className="text-sm text-ink bg-success/10 border border-success/20 rounded-md px-3 py-2 mb-4">
          Password updated. Sign in with your new password.
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <Label htmlFor="login-email">Email</Label>
          <Input
            id="login-email"
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <PasswordField label="Password" value={password} onChange={setPassword} />
        <div className="flex justify-end -mt-2">
          <Link href="/forgot-password" className="text-[13px] text-clinical hover:underline">
            Forgot password?
          </Link>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={loading} className="w-full h-9">
          {loading ? "Signing in…" : "Sign in"}
        </Button>
        {slow && (
          <p className="text-xs text-muted text-center">
            Connecting to the server. The first sign-in of the day can take a few seconds.
          </p>
        )}
      </form>
    </AuthLayout>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

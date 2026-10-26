"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, rememberClinic, setToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import AuthLayout from "@/components/AuthLayout";
import PasswordField, { passwordIsValid } from "@/components/PasswordField";

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!token) {
    return (
      <AuthLayout title="Link incomplete" subtitle="This reset link is missing its code.">
        <Link href="/forgot-password" className="text-sm text-clinical hover:underline">
          Request a new reset link
        </Link>
      </AuthLayout>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await api.resetPassword(token, password);
      setToken(res.access_token);
      rememberClinic(res.clinic);
      router.replace("/");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout title="Choose a new password" subtitle="You'll be signed in once it's saved.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" showRules autoFocus />
        <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}{" "}
            {error.includes("expired") && (
              <Link href="/forgot-password" className="underline">Request a new link</Link>
            )}
          </p>
        )}
        <Button type="submit" disabled={loading || !passwordIsValid(password)} className="w-full" size="lg">
          {loading ? "Saving…" : "Save password & sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}

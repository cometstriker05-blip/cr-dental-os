"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, setToken, clearToken } from "@/lib/api";
import { Button } from "@/components/ui/button";
import AuthLayout from "@/components/AuthLayout";
import PasswordField, { passwordIsValid } from "@/components/PasswordField";

/** First sign-in (or after an admin reset): the account must pick its own password. */
export default function ChangePasswordPage() {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("The two new passwords don't match.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await api.changePassword(current, password);
      setToken(res.access_token);
      router.replace("/");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Set your own password"
      subtitle="You're signed in with a temporary password. Choose a private one to continue."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <PasswordField label="Temporary password" value={current} onChange={setCurrent} autoFocus />
        <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" showRules />
        <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={loading || !passwordIsValid(password)} className="w-full" size="lg">
          {loading ? "Saving…" : "Save & continue"}
        </Button>
        <button
          type="button"
          onClick={() => { clearToken(); router.replace("/login"); }}
          className="w-full text-sm text-muted hover:text-ink"
        >
          Sign out
        </button>
      </form>
    </AuthLayout>
  );
}

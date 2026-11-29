"use client";

import { useActionState, useRef } from "react";
import { Button, Field } from "@/components/ui";
import { signIn } from "./actions";

const DEMO = [["Reception", "reception@demo.clinic"], ["Doctor", "doctor@demo.clinic"], ["Admin", "admin@demo.clinic"]];

export function LoginForm({ demo }: { demo: boolean }) {
  const [state, action, pending] = useActionState(signIn, {});
  const email = useRef<HTMLInputElement>(null);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Email"><input ref={email} name="email" type="email" autoComplete="username" required className="input" /></Field>
      <Field label="Password"><input name="password" type="password" autoComplete="current-password" required className="input" /></Field>
      {state?.error && <p className="text-[13px] text-red" role="alert">{state.error}</p>}
      <Button variant="primary" size="lg" disabled={pending} className="mt-1">{pending ? "Signing in…" : "Sign in"}</Button>
      {demo && (
        <div className="mt-4 pt-4 border-t border-line">
          <p className="text-xs text-muted mb-2">Demo clinic: pick a role to fill the email.</p>
          <div className="flex gap-2">
            {DEMO.map(([label, addr]) => (
              <button key={addr} type="button" onClick={() => { if (email.current) email.current.value = addr; }}
                className="flex-1 h-8 rounded-lg border border-line-strong text-[13px] text-ink-2 hover:bg-sunken">{label}</button>
            ))}
          </div>
        </div>
      )}
    </form>
  );
}

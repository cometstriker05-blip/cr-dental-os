"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Mirrors backend/app/auth.py password_problem() so people see the rules before submitting. */
export function passwordChecks(pw: string) {
  return [
    { ok: pw.length >= 8, label: "At least 8 characters" },
    { ok: /[a-zA-Z]/.test(pw) && /[^a-zA-Z]/.test(pw), label: "Letters plus a number or symbol" },
  ];
}

export function passwordIsValid(pw: string) {
  return passwordChecks(pw).every((c) => c.ok);
}

export default function PasswordField({
  label,
  value,
  onChange,
  autoComplete = "current-password",
  showRules = false,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
  showRules?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          required
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="pr-16"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 px-3 text-xs font-medium text-muted hover:text-ink"
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
      {showRules && (
        <ul className="mt-2 space-y-1">
          {passwordChecks(value).map((c) => (
            <li key={c.label} className={`text-xs flex items-center gap-1.5 ${c.ok ? "text-success" : "text-muted"}`}>
              <span aria-hidden>{c.ok ? "✓" : "○"}</span>
              {c.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

"use client";

import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { ageFrom } from "@/lib/format";

export type PickedPatient = { id: string; full_name: string; phone?: string; date_of_birth?: string | null };

/**
 * Search-as-you-type patient selector. Searches the server (so it works with
 * thousands of patients, not just the first page), and can register a new
 * patient inline with just a name and phone — the front desk's most common
 * "walk-in" case.
 */
export default function PatientPicker({
  value,
  onChange,
  autoFocus,
  allowCreate = true,
}: {
  value: PickedPatient | null;
  onChange: (p: PickedPatient | null) => void;
  autoFocus?: boolean;
  allowCreate?: boolean;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (value) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      api.listPatients(q)
        .then((rows) => { setResults(rows.slice(0, 8)); setActive(0); })
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(t);
  }, [query, value]);

  const looksLikePhone = /^[\d\s+-]{6,}$/.test(query.trim());

  function startCreate() {
    setNewName(looksLikePhone ? "" : query.trim());
    setNewPhone(looksLikePhone ? query.trim() : "");
    setCreateError(null);
    setCreating(true);
  }

  async function createPatient() {
    const name = newName.trim();
    const phone = newPhone.trim();
    if (!name || phone.replace(/\D/g, "").length < 10) {
      setCreateError("Enter the patient's name and a 10-digit mobile number.");
      return;
    }
    setCreateError(null);
    try {
      const p = await api.createPatient({ full_name: name, phone });
      onChange(p);
      setCreating(false);
      setOpen(false);
    } catch (e: any) {
      setCreateError(e.message);
    }
  }

  if (value) {
    const age = ageFrom(value.date_of_birth);
    return (
      <div className="flex items-center gap-3 border border-line rounded-md px-3 py-2 bg-surface">
        <div className="w-8 h-8 rounded-full bg-clinical/10 text-clinical flex items-center justify-center text-sm font-semibold shrink-0">
          {value.full_name.charAt(0).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-ink truncate">{value.full_name}</p>
          <p className="text-xs text-muted">{[value.phone, age != null ? `${age} yrs` : null].filter(Boolean).join(" · ")}</p>
        </div>
        <button
          type="button"
          onClick={() => { onChange(null); setQuery(""); setTimeout(() => inputRef.current?.focus(), 0); }}
          className="text-xs text-muted hover:text-ink"
        >
          Change
        </button>
      </div>
    );
  }

  const showCreate = allowCreate && query.trim().length >= 2 && !loading;
  const optionCount = results.length + (showCreate ? 1 : 0);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, optionCount - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    if (e.key === "Enter") {
      e.preventDefault();
      if (active < results.length) { onChange(results[active]); setOpen(false); }
      else if (showCreate) startCreate();
    }
    if (e.key === "Escape") setOpen(false);
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoFocus={autoFocus}
        placeholder="Search patient by name or phone…"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setCreating(false); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-clinical/30"
      />
      {open && query.trim().length >= 2 && (
        <div id={listId} role="listbox" className="absolute z-50 mt-1 w-full rounded-lg border border-line bg-surface shadow-panel overflow-hidden">
          {loading && <p className="px-3 py-2 text-xs text-muted">Searching…</p>}
          {!loading && results.length === 0 && !creating && (
            <p className="px-3 py-2 text-xs text-muted">No patient matches “{query.trim()}”.</p>
          )}
          {results.map((p, i) => {
            const age = ageFrom(p.date_of_birth);
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseEnter={() => setActive(i)}
                onClick={() => { onChange(p); setOpen(false); }}
                className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 text-sm ${i === active ? "bg-clinical/10" : ""}`}
              >
                <span className="text-ink font-medium truncate">{p.full_name}</span>
                <span className="text-xs text-muted shrink-0">{[p.phone, age != null ? `${age}y` : null].filter(Boolean).join(" · ")}</span>
              </button>
            );
          })}
          {showCreate && !creating && (
            <button
              type="button"
              role="option"
              aria-selected={active === results.length}
              onMouseEnter={() => setActive(results.length)}
              onClick={startCreate}
              className={`w-full text-left px-3 py-2 text-sm text-clinical border-t border-line ${active === results.length ? "bg-clinical/10" : ""}`}
            >
              + Add new patient{!looksLikePhone ? ` “${query.trim()}”` : ""}
            </button>
          )}
          {creating && (
            <div className="p-3 border-t border-line space-y-2">
              <p className="text-xs font-medium text-ink">New patient</p>
              <input
                autoFocus={!newName}
                placeholder="Full name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
              />
              <input
                autoFocus={!!newName}
                inputMode="tel"
                placeholder="Mobile number"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); createPatient(); } }}
                className="w-full border border-line rounded-md px-3 py-2 text-sm bg-surface text-ink"
              />
              {createError && <p className="text-xs text-danger">{createError}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={createPatient} className="flex-1 bg-primary text-onPrimary text-xs font-semibold py-2 rounded-md hover:bg-primaryDark">
                  Add patient
                </button>
                <button type="button" onClick={() => setCreating(false)} className="text-xs text-muted px-3 hover:text-ink">Cancel</button>
              </div>
              <p className="text-[11px] text-muted">History, allergies and address can be added later from their chart.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

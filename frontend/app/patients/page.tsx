"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import Modal from "@/components/Modal";
import PatientForm from "@/components/PatientForm";
import { RowsSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/Toast";
import { ageFrom, dayLabel, formatDate, formatINR } from "@/lib/format";

const PAGE = 50;

function PatientsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { toast } = useToast();
  const [patients, setPatients] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (params.get("new")) {
      setShowForm(true);
      router.replace("/patients");
    }
  }, [params, router]);

  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => {
      api.listPatients(search.trim() || undefined)
        .then((rows) => { setPatients(rows); setHasMore(rows.length === PAGE); setError(null); })
        .catch((e) => setError(e.message))
        .finally(() => setLoading(false));
    }, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [search]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const rows = await api.listPatients(search.trim() || undefined, patients.length);
      setPatients((prev) => [...prev, ...rows]);
      setHasMore(rows.length === PAGE);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-3xl font-serif font-semibold text-ink tracking-tight">Patients</h2>
          <p className="text-sm text-muted">Search, register and open patient charts.</p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline"><Link href="/patients/import">Import records</Link></Button>
          <Button onClick={() => setShowForm(true)}>+ New patient</Button>
        </div>
      </div>

      <label htmlFor="patient-search" className="sr-only">Search patients</label>
      <input
        id="patient-search"
        type="search"
        autoFocus
        placeholder="Search by name or phone…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full border border-line rounded-lg px-4 py-2.5 text-sm mb-5 bg-surface text-ink shadow-card focus:outline-none focus:ring-2 focus:ring-primary/30"
      />

      {error && <p className="text-sm text-danger mb-4" role="alert">{error}</p>}

      <div className="border border-line rounded-xl bg-surface shadow-card divide-y divide-line">
        {loading && patients.length === 0 && <RowsSkeleton rows={6} />}
        {!loading && patients.length === 0 && (
          <div className="px-5 py-12 text-center">
            <p className="text-sm text-muted mb-3">{search ? `No patient matches “${search}”.` : "No patients registered yet."}</p>
            <Button size="sm" onClick={() => setShowForm(true)}>+ Register {search && !/\d/.test(search) ? `“${search}”` : "a patient"}</Button>
          </div>
        )}
        {patients.map((p) => {
          const age = ageFrom(p.date_of_birth);
          const meta = [p.phone, age != null ? `${age} yrs` : null, p.gender].filter(Boolean).join(" · ");
          return (
            <Link key={p.id} href={`/patients/${p.id}`} className="px-5 py-3.5 flex items-center gap-4 hover:bg-paper transition-colors">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm shrink-0">
                {p.full_name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-ink font-medium text-sm flex items-center gap-2 flex-wrap">
                  {p.full_name}
                  {p.allergies && (
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-danger bg-danger/10 px-1.5 py-0.5 rounded" title={`Allergies: ${p.allergies}`}>
                      Allergy
                    </span>
                  )}
                </p>
                <p className="text-muted text-xs truncate">{meta}{p.chief_complaint ? ` · ${p.chief_complaint}` : ""}</p>
              </div>
              <div className="hidden md:block text-right text-xs w-36 shrink-0">
                {p.next_visit ? (
                  <p className="text-primary">Next: {dayLabel(p.next_visit)}</p>
                ) : p.last_visit ? (
                  <p className="text-muted">Last visit {formatDate(p.last_visit)}</p>
                ) : (
                  <p className="text-muted">New patient</p>
                )}
              </div>
              <div className="text-right text-xs w-24 shrink-0">
                {p.balance_due > 0 ? <p className="text-warning font-medium">{formatINR(p.balance_due)} due</p> : <p className="text-muted/60">—</p>}
              </div>
            </Link>
          );
        })}
      </div>

      {hasMore && (
        <div className="text-center mt-4">
          <Button variant="outline" onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Loading…" : "Show more patients"}</Button>
        </div>
      )}

      <Modal open={showForm} onClose={() => setShowForm(false)} title="Register new patient" wide>
        <PatientForm
          onSaved={(p) => {
            setShowForm(false);
            toast(`${p.full_name} registered`, "success");
            router.push(`/patients/${p.id}`);
          }}
        />
      </Modal>
    </div>
  );
}

export default function PatientsPage() {
  return (
    <Suspense>
      <PatientsInner />
    </Suspense>
  );
}

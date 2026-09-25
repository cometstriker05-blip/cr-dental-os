"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { Plus, Search } from "lucide-react";
import Avatar from "@/components/Avatar";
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
      <PageHeader
        title="Patients"
        actions={<><Button asChild variant="outline"><Link href="/patients/import">Import</Link></Button><Button onClick={() => setShowForm(true)}><Plus size={16} /> New patient</Button></>}
      />

      <div className="relative mb-4">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
        <label htmlFor="patient-search" className="sr-only">Search patients</label>
        <input
          id="patient-search"
          type="search"
          autoFocus
          placeholder="Search by name or phone number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full border rounded-lg pl-9 pr-3 h-10 text-sm bg-surface text-ink"
        />
      </div>

      {error && <p className="text-sm text-danger mb-4" role="alert">{error}</p>}

      <div className="border border-line rounded-xl bg-surface overflow-hidden">
        <div className="hidden md:grid grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_7rem] gap-4 px-4 h-9 items-center border-b border-line bg-paper/50 text-xs font-medium text-muted">
          <span>Name</span><span>Phone</span><span>Age</span><span>Visits</span><span className="text-right">Balance</span>
        </div>
        {loading && patients.length === 0 && <RowsSkeleton rows={8} />}
        {!loading && patients.length === 0 && (
          <div className="px-5 py-14 text-center">
            <p className="text-sm text-ink font-medium">{search ? `No one matches “${search}”` : "No patients yet"}</p>
            <p className="text-sm text-muted mt-1 mb-4">{search ? "Check the spelling, or register them now." : "Register your first patient, or import your existing records."}</p>
            <Button size="sm" onClick={() => setShowForm(true)}><Plus size={15} /> Register {search && !/\d/.test(search) ? `“${search}”` : "a patient"}</Button>
          </div>
        )}
        <ul className="divide-y divide-line">
          {patients.map((p) => {
            const age = ageFrom(p.date_of_birth);
            const ageSex = [age != null ? `${age}` : null, p.gender ? p.gender.charAt(0).toUpperCase() : null].filter(Boolean).join(" ");
            return (
              <li key={p.id}>
                <Link href={`/patients/${p.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_7rem] gap-x-4 items-center px-4 py-2.5 hover:bg-paper/70">
                  <span className="flex items-center gap-3 min-w-0">
                    <Avatar name={p.full_name} size={30} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-medium text-ink truncate">{p.full_name}</span>
                        {p.allergies && (
                          <span className="text-2xs font-medium text-danger bg-danger/[0.08] px-1.5 rounded shrink-0" title={`Allergies: ${p.allergies}`}>Allergy</span>
                        )}
                      </span>
                      <span className="block md:hidden text-xs text-muted truncate">{[p.phone, ageSex].filter(Boolean).join(" · ")}</span>
                      {p.chief_complaint && <span className="hidden md:block text-xs text-muted truncate">{p.chief_complaint}</span>}
                    </span>
                  </span>
                  <span className="hidden md:block text-sm text-ink/80 tabular-nums truncate">{p.phone}</span>
                  <span className="hidden md:block text-sm text-ink/80 tabular-nums">{ageSex || "–"}</span>
                  <span className="hidden md:block text-[13px] truncate">
                    {p.next_visit ? <span className="text-clinical">Next {dayLabel(p.next_visit)}</span>
                      : p.last_visit ? <span className="text-muted">Last {formatDate(p.last_visit)}</span>
                      : <span className="text-faint">No visits yet</span>}
                  </span>
                  <span className="text-right text-[13px] tabular-nums">
                    {p.balance_due > 0 ? <span className="text-warning font-medium">{formatINR(p.balance_due)}</span> : <span className="hidden md:inline text-faint">–</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {hasMore && (
        <div className="text-center mt-4">
          <Button variant="ghost" onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Loading…" : "Show more patients"}</Button>
        </div>
      )}

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New patient" wide>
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

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { AI_ENABLED } from "@/lib/config";

const FIELD_LABELS: Record<string, string> = {
  full_name: "Full name",
  date_of_birth: "Date of birth",
  gender: "Gender",
  phone: "Phone",
  email: "Email",
  address: "Address",
  medical_history: "Medical history",
  dental_history: "Dental history",
  allergies: "Allergies",
  current_medications: "Current medications",
  insurance_provider: "Insurance provider",
  insurance_policy_number: "Insurance policy number",
};

function ScanTab() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [extracted, setExtracted] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setExtracted(null);
    setError(null);
  }

  async function handleScan() {
    if (!file) return;
    setScanning(true);
    setError(null);
    try {
      const result = await api.scanPatientDocument(file);
      setExtracted(result);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setScanning(false);
    }
  }

  async function handleSave() {
    if (!extracted) return;
    setSaving(true);
    setError(null);
    try {
      const { extraction_notes, ...patientData } = extracted;
      // Drop nulls — the create endpoint expects omitted fields, not null
      const cleaned = Object.fromEntries(Object.entries(patientData).filter(([, v]) => v !== null && v !== ""));
      const patient = await api.createPatient(cleaned);
      router.push(`/patients/${patient.id}`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="border border-line rounded-xl bg-surface shadow-card p-5">
        <h3 className="text-sm font-medium text-ink mb-3">1. Upload a photo of the old record</h3>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileSelect} className="text-sm mb-4" />
        {preview && (
          <img src={preview} alt="Preview" className="w-full rounded-lg border border-line mb-4 max-h-80 object-contain" />
        )}
        {file && (
          <button
            onClick={handleScan}
            disabled={scanning}
            className="w-full bg-primary text-white text-sm py-2.5 rounded-md hover:bg-primaryDark disabled:opacity-60"
          >
            {scanning ? "Reading document..." : "Scan & extract details"}
          </button>
        )}
        {error && <p className="text-sm text-danger mt-3">{error}</p>}
      </div>

      <div className="border border-line rounded-xl bg-surface shadow-card p-5">
        <h3 className="text-sm font-medium text-ink mb-3">2. Review before saving</h3>
        {!extracted && <p className="text-sm text-muted">Extracted fields will appear here for you to check — nothing is saved automatically.</p>}
        {extracted && (
          <div className="space-y-3">
            {extracted.extraction_notes && (
              <p className="text-xs text-accent bg-accent/10 px-3 py-2 rounded-md">
                ⚠ {extracted.extraction_notes}
              </p>
            )}
            {Object.entries(FIELD_LABELS).map(([key, label]) => (
              <div key={key}>
                <label className="block text-xs text-ink/70 mb-1">{label}</label>
                <input
                  value={extracted[key] ?? ""}
                  onChange={(e) => setExtracted({ ...extracted, [key]: e.target.value })}
                  className="w-full border border-line rounded-md px-3 py-2 text-sm"
                />
              </div>
            ))}
            <button
              onClick={handleSave}
              disabled={saving || !extracted.full_name || !extracted.phone}
              className="w-full bg-clinical text-white text-sm py-2.5 rounded-md hover:bg-clinical/90 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Confirm & save patient"}
            </button>
            {(!extracted.full_name || !extracted.phone) && (
              <p className="text-xs text-muted">Name and phone are required before saving.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CsvTab() {
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ created: number; errors: any[]; total_rows: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleImport() {
    if (!file) return;
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.bulkImportPatients(file);
      setResult(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="border border-line rounded-xl bg-surface shadow-card p-6 max-w-2xl">
      <h3 className="text-sm font-medium text-ink mb-2">Import patients from a spreadsheet</h3>
      <p className="text-xs text-muted mb-4">
        Upload a CSV with a header row. Required columns: <code className="bg-paper px-1 rounded">full_name</code>,{" "}
        <code className="bg-paper px-1 rounded">phone</code>. Optional: date_of_birth (YYYY-MM-DD), gender, email,
        address, medical_history, dental_history, allergies, current_medications, insurance_provider,
        insurance_policy_number.
      </p>
      <input
        type="file"
        accept=".csv"
        onChange={(e) => { setFile(e.target.files?.[0] || null); setResult(null); setError(null); }}
        className="text-sm mb-4"
      />
      {file && (
        <button
          onClick={handleImport}
          disabled={importing}
          className="bg-primary text-white text-sm px-4 py-2.5 rounded-md hover:bg-primaryDark disabled:opacity-60"
        >
          {importing ? "Importing..." : "Import patients"}
        </button>
      )}

      {error && <p className="text-sm text-danger mt-4">{error}</p>}

      {result && (
        <div className="mt-5 pt-5 border-t border-line">
          <p className="text-sm text-ink mb-2">
            <span className="text-success font-medium">{result.created}</span> of {result.total_rows} rows imported successfully.
          </p>
          {result.errors.length > 0 && (
            <div>
              <p className="text-xs text-muted mb-2">{result.errors.length} row(s) had issues:</p>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {result.errors.map((e, i) => (
                  <p key={i} className="text-xs text-accent bg-accent/10 px-3 py-1.5 rounded-md">
                    Row {e.row}: {e.error}
                  </p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ImportPatientsPage() {
  // Scan uses the AI vision model, so it's hidden in trial mode — default to CSV.
  const [tab, setTab] = useState<"scan" | "csv">(AI_ENABLED ? "scan" : "csv");

  return (
    <div>
      <h2 className="font-display text-[1.75rem] md:text-[2rem] leading-tight font-semibold text-ink mb-1">Import old patient records</h2>
      <p className="text-sm text-muted mb-6">
        {AI_ENABLED
          ? "Digitize paper records by photo, or bring in a spreadsheet of existing patients."
          : "Bring in a spreadsheet of existing patients."}
      </p>

      {AI_ENABLED && (
        <div className="flex gap-6 border-b border-line mb-6">
          <button onClick={() => setTab("scan")} className={`text-sm pb-3 border-b-2 ${tab === "scan" ? "border-clinical text-ink font-medium" : "border-transparent text-muted"}`}>
            Scan document
          </button>
          <button onClick={() => setTab("csv")} className={`text-sm pb-3 border-b-2 ${tab === "csv" ? "border-clinical text-ink font-medium" : "border-transparent text-muted"}`}>
            Bulk CSV import
          </button>
        </div>
      )}

      {AI_ENABLED && tab === "scan" ? <ScanTab /> : <CsvTab />}
    </div>
  );
}

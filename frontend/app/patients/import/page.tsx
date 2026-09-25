"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { AI_ENABLED } from "@/lib/config";
import { Download } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import Segmented from "@/components/Segmented";
import FileDrop from "@/components/FileDrop";
import { Button } from "@/components/ui/button";

const CSV_TEMPLATE =
  "full_name,phone,date_of_birth,gender,email,address,medical_history,dental_history,allergies,current_medications,insurance_provider,insurance_policy_number\n" +
  "Lakshmi Narayanan,9840012345,1978-04-12,Female,,\"12, 2nd Street, Alapakkam\",Diabetic,RCT 36 in 2021,Penicillin,Metformin,,\n";

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "patients-template.csv" });
  a.click();
  URL.revokeObjectURL(url);
}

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

  function handleFileSelect(f: File | null) {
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
      <div className="border border-line rounded-xl bg-surface p-5">
        <h3 className="text-sm font-medium text-ink mb-3">1. Upload a photo of the old record</h3>
        <div className="mb-4"><FileDrop accept="image/jpeg,image/png,image/webp" file={file} onFile={handleFileSelect} hint="JPG, PNG or WebP photo of the case sheet" /></div>
        {preview && (
          <img src={preview} alt="Preview" className="w-full rounded-lg border border-line mb-4 max-h-80 object-contain" />
        )}
        {file && (
          <Button onClick={handleScan} disabled={scanning} className="w-full">
            {scanning ? "Reading document…" : "Scan & extract details"}
          </Button>
        )}
        {error && <p className="text-sm text-danger mt-3">{error}</p>}
      </div>

      <div className="border border-line rounded-xl bg-surface p-5">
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
    <div className="border border-line rounded-xl bg-surface p-6 max-w-2xl">
      <h3 className="text-sm font-medium text-ink mb-2">Import patients from a spreadsheet</h3>
      <p className="text-xs text-muted mb-4">
        Upload a CSV with a header row. Required columns: <code className="bg-paper px-1 rounded">full_name</code>,{" "}
        <code className="bg-paper px-1 rounded">phone</code>. Optional: date_of_birth (YYYY-MM-DD), gender, email,
        address, medical_history, dental_history, allergies, current_medications, insurance_provider,
        insurance_policy_number.
      </p>
      <div className="mb-4">
        <FileDrop accept=".csv" file={file} onFile={(f) => { setFile(f); setResult(null); setError(null); }}
          hint="CSV exported from Excel or Google Sheets" />
      </div>
      <div className="flex flex-wrap gap-2">
        {file && (
          <Button onClick={handleImport} disabled={importing}>
            {importing ? "Importing…" : "Import patients"}
          </Button>
        )}
        <Button variant="outline" onClick={downloadTemplate}><Download size={16} /> Download template</Button>
      </div>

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
      <PageHeader
        eyebrow="Patients"
        title="Import old records"
        description={AI_ENABLED
          ? "Digitise paper case sheets from a photo, or bring in a spreadsheet of existing patients."
          : "Bring in a spreadsheet of existing patients."}
        actions={AI_ENABLED && (
          <Segmented label="Import method" value={tab} onChange={setTab}
            options={[["scan", "Scan case sheet"], ["csv", "Spreadsheet (CSV)"]] as const} />
        )}
      />

      {AI_ENABLED && tab === "scan" ? <ScanTab /> : <CsvTab />}
    </div>
  );
}

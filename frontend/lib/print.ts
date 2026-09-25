// Printable clinic documents (invoice/receipt, prescription, day-sheet).
// Uses a self-contained popup window with its own print stylesheet so it never
// fights the app's layout/theme — what you see is exactly what prints. No
// external dependency; the browser's native "Save as PDF" gives you a PDF too.

import { ageFrom } from "@/lib/format";
import { getClinic } from "@/lib/clinic";



function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(n: number): string {
  return "₹" + (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d?: string | Date): string {
  const date = d ? new Date(d) : new Date();
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

const BASE_CSS = `
  * { box-sizing: border-box; }
  body { font-family: 'Inter', system-ui, sans-serif; color: #12181b; margin: 0; padding: 32px 36px; font-size: 13px; line-height: 1.5; }
  .letterhead { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #d62a22; padding-bottom: 14px; margin-bottom: 22px; }
  .clinic-name { font-family: Georgia, 'Newsreader', serif; font-size: 22px; font-weight: 600; color: #d62a22; }
  .clinic-sub { font-size: 11px; color: #55606b; margin-top: 2px; }
  .clinic-contact { text-align: right; font-size: 11px; color: #55606b; }
  .doc-title { font-family: Georgia, serif; font-size: 16px; font-weight: 600; margin: 0 0 4px; letter-spacing: .04em; text-transform: uppercase; }
  .meta { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 18px; }
  .meta-block { font-size: 12px; }
  .meta-label { color: #8a94a6; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 4px; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; color: #8a94a6; border-bottom: 1px solid #e7e9ef; padding: 7px 8px; }
  td { padding: 8px; border-bottom: 1px solid #f0f1f5; font-size: 12px; }
  .num { text-align: right; }
  .totals { margin-left: auto; width: 260px; margin-top: 12px; }
  .totals td { border: none; padding: 4px 8px; }
  .totals .grand { font-weight: 700; font-size: 15px; border-top: 2px solid #12181b; padding-top: 8px; }
  .rx-symbol { font-family: Georgia, serif; font-size: 30px; font-weight: 700; color: #d62a22; line-height: 1; }
  .rx-body { white-space: pre-wrap; min-height: 200px; padding: 14px 0; font-size: 14px; }
  .note-box { white-space: pre-wrap; background: #f7f8fa; border-radius: 8px; padding: 12px 14px; font-size: 12px; }
  .sign { margin-top: 60px; text-align: right; font-size: 12px; }
  .sign-line { display: inline-block; border-top: 1px solid #12181b; padding-top: 4px; min-width: 200px; }
  .foot { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e7e9ef; text-align: center; font-size: 10px; color: #8a94a6; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10px; font-weight: 600; text-transform: capitalize; }
  @media print { body { padding: 0; } @page { margin: 16mm; } }
`;

function letterhead(): string {
  const c = getClinic();
  const contact = [c.address, c.phone, c.email, c.website].filter(Boolean).map((x) => esc(x)).join("<br/>");
  return `
    <div class="letterhead">
      <div>
        <div class="clinic-name">${esc(c.clinic_name)}</div>
        <div class="clinic-sub">${[c.lead_doctor, c.tagline].filter(Boolean).map((x) => esc(x)).join(" · ")}</div>
      </div>
      <div class="clinic-contact">${contact}</div>
    </div>`;
}

function openPrintWindow(title: string, inner: string) {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) {
    alert("Please allow pop-ups for this site to print documents.");
    return;
  }
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"/><title>${esc(title)}</title>` +
      `<style>${BASE_CSS}</style></head><body>` +
      letterhead() +
      inner +
      `<div class="foot">${esc(getClinic().clinic_name)} · Printed ${fmtDate()} · Computer-generated document</div>` +
      `<script>window.onload=function(){setTimeout(function(){window.print();},150);}<\/script>` +
      `</body></html>`
  );
  w.document.close();
}

// ---------------------------------------------------------------------------

export const PAYMENT_METHODS: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  bank_transfer: "Bank transfer",
  insurance: "Insurance",
  other: "Other",
};

/** `patient` is optional — invoices from the API carry patient_name/phone. */
export function printInvoice(invoice: any, patient?: any) {
  const items: any[] = invoice.items || [];
  const payments: any[] = invoice.payments || [];
  const balance = Math.max(0, (invoice.total || 0) - (invoice.amount_paid || 0));
  const hasTax = (invoice.tax_total || 0) > 0;
  const name = patient?.full_name || invoice.patient_name || "Patient";
  const phone = patient?.phone || invoice.patient_phone || "";

  const rows = items.length
    ? items
        .map((it) => {
          const line = (it.quantity || 0) * (it.unit_price || 0);
          return `<tr>
            <td>${esc(it.description)}</td>
            <td class="num">${esc(it.quantity)}</td>
            <td class="num">${money(it.unit_price)}</td>
            ${hasTax ? `<td class="num">${esc(it.tax_percent)}%</td>` : ""}
            <td class="num">${money(line)}</td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="${hasTax ? 5 : 4}" style="color:#8a94a6">No line items.</td></tr>`;

  const payRows = payments.length
    ? `<div class="meta-label" style="margin-top:16px">Payments received</div>
       <table><thead><tr><th>Date</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead><tbody>${payments
         .map(
           (p) => `<tr><td>${fmtDate(p.paid_at)}</td><td>${esc(PAYMENT_METHODS[p.method] || p.method)}</td><td>${esc(p.reference || "—")}</td><td class="num">${money(p.amount)}</td></tr>`
         )
         .join("")}</tbody></table>`
    : "";

  openPrintWindow(`Invoice ${invoice.invoice_number}`, `
    <div class="doc-title">${hasTax ? "Tax Invoice" : "Invoice"} ${balance <= 0.005 ? "/ Receipt" : ""}</div>
    <div class="meta">
      <div class="meta-block">
        <div class="meta-label">Billed to</div>
        <strong>${esc(name)}</strong><br/>
        ${esc(phone)}${patient?.address ? "<br/>" + esc(patient.address) : ""}
      </div>
      <div class="meta-block" style="text-align:right">
        <div class="meta-label">Invoice</div>
        <strong>${esc(invoice.invoice_number)}</strong><br/>
        Date: ${fmtDate(invoice.created_at)}<br/>
        ${getClinic().gstin ? `GSTIN: ${esc(getClinic().gstin)}<br/>` : ""}
        Status: <span style="text-transform:capitalize">${esc((invoice.status || "").replace(/_/g, " "))}</span>
      </div>
    </div>
    <table>
      <thead><tr><th>Treatment / service</th><th class="num">Qty</th><th class="num">Rate</th>${hasTax ? '<th class="num">GST</th>' : ""}<th class="num">Amount</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <table class="totals">
      <tr><td>Subtotal</td><td class="num">${money(invoice.subtotal)}</td></tr>
      ${hasTax ? `<tr><td>GST</td><td class="num">${money(invoice.tax_total)}</td></tr>` : ""}
      ${(invoice.discount || 0) > 0 ? `<tr><td>Discount</td><td class="num">− ${money(invoice.discount)}</td></tr>` : ""}
      <tr class="grand"><td>Total</td><td class="num">${money(invoice.total)}</td></tr>
      <tr><td>Paid</td><td class="num">${money(invoice.amount_paid)}</td></tr>
      <tr style="font-weight:600"><td>Balance due</td><td class="num">${money(balance)}</td></tr>
    </table>
    ${payRows}
    ${invoice.notes ? `<div class="note-box" style="margin-top:16px">${esc(invoice.notes)}</div>` : ""}
    <div class="sign"><span class="sign-line">Authorised signatory</span></div>
    <p style="text-align:center;margin-top:24px;font-size:12px;color:#55606b;white-space:pre-wrap">${esc(getClinic().invoice_footer || `Thank you for choosing ${getClinic().clinic_name}.`)}</p>
  `);
}

export function printPrescription(note: any, patient: any, doctorName?: string) {
  const years = ageFrom(patient?.date_of_birth);
  const age = years != null ? `${years} yrs` : "";
  openPrintWindow(`Prescription — ${patient?.full_name || "Patient"}`, `
    <div class="doc-title">Prescription</div>
    <div class="meta">
      <div class="meta-block">
        <div class="meta-label">Patient</div>
        <strong>${esc(patient?.full_name || "Patient")}</strong>
        ${age ? " · " + esc(age) : ""}${patient?.gender ? " · " + esc(patient.gender) : ""}<br/>
        ${esc(patient?.phone || "")}
      </div>
      <div class="meta-block" style="text-align:right">
        <div class="meta-label">Date</div>${fmtDate(note?.created_at)}
      </div>
    </div>
    ${patient?.allergies ? `<div style="margin-bottom:12px;padding:8px 12px;border:1px solid #d62a22;border-radius:6px;color:#d62a22;font-weight:600">Allergies: ${esc(patient.allergies)}</div>` : ""}
    ${note?.note ? `<div class="meta-label">Clinical note / diagnosis</div><div class="note-box">${esc(note.note)}</div>` : ""}
    <div style="margin-top:18px" class="rx-symbol">℞</div>
    <div class="rx-body">${esc(note?.prescription || "")}</div>
    ${getClinic().prescription_footer ? `<div class="meta-label" style="margin-top:8px">Advice</div><div class="note-box">${esc(getClinic().prescription_footer)}</div>` : ""}
    <div class="sign">
      <span class="sign-line">
        ${esc(note?.doctor_name || doctorName || getClinic().lead_doctor || "")}
        ${note?.doctor_qualification ? `<br/><span style="font-size:11px;color:#55606b">${esc(note.doctor_qualification)}</span>` : ""}
        ${note?.doctor_registration_number ? `<br/><span style="font-size:11px;color:#55606b">Reg. No. ${esc(note.doctor_registration_number)}</span>` : ""}
      </span>
    </div>
  `);
}

/** `appts` come from the appointments API, which includes patient/doctor names. */
export function printDaySheet(day: Date, appts: any[]) {
  const sorted = [...appts]
    .filter((a) => a.status !== "cancelled")
    .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
  const rows = sorted.length
    ? sorted
        .map((a) => {
          const t = new Date(a.start_time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
          return `<tr>
            <td>${esc(t)}</td>
            <td>${esc(a.patient_name || "—")}</td>
            <td>${esc(a.patient_phone || "")}</td>
            <td>${esc(a.reason || "—")}</td>
            <td>${esc(a.doctor_name || "—")}</td>
            <td style="text-transform:capitalize">${esc((a.status || "").replace(/_/g, " "))}</td>
          </tr>`;
        })
        .join("")
    : `<tr><td colspan="6" style="color:#8a94a6">No appointments scheduled.</td></tr>`;

  openPrintWindow(`Day sheet — ${fmtDate(day)}`, `
    <div class="doc-title">Appointment Day Sheet</div>
    <div class="meta"><div class="meta-block"><div class="meta-label">Date</div><strong>${fmtDate(day)}</strong> · ${sorted.length} appointment(s)</div></div>
    <table>
      <thead><tr><th>Time</th><th>Patient</th><th>Phone</th><th>Treatment</th><th>Doctor</th><th>Status</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `);
}

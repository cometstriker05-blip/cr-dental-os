"use client";

import { useState } from "react";
import { MessageCircle, Pencil } from "lucide-react";
import { BookingButton } from "@/components/BookingDialog";
import { MessageDialog } from "@/components/RequestActions";
import { Choice, Dialog, useAction } from "@/components/client";
import { Button, Field } from "@/components/ui";
import { updatePatient } from "../../actions";

type P = { id: number; name: string; phone: string; age: number | null; sex: string | null; guardian: string | null; area: string | null; alerts: string[]; medicines: string | null; referredBy: string | null };

export function PatientActions({ patient, canBook, today, slots }: { patient: P; canBook: boolean; today: string; slots: string[] }) {
  const [dlg, setDlg] = useState<null | "msg" | "edit">(null);
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => setDlg("edit")}><Pencil size={15} />Edit</Button>
      <Button onClick={() => setDlg("msg")}><MessageCircle size={15} />Message</Button>
      {canBook && <BookingButton today={today} slots={slots} label="Book visit" phone={patient.phone} />}
      {dlg === "msg" && <MessageDialog patientId={patient.id} onClose={() => setDlg(null)} />}
      {dlg === "edit" && <EditDialog p={patient} onClose={() => setDlg(null)} />}
    </div>
  );
}

function EditDialog({ p, onClose }: { p: P; onClose: () => void }) {
  const { run, pending } = useAction();
  const [f, setF] = useState({ ...p, age: p.age?.toString() ?? "", alertsText: p.alerts.join(", ") });
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Dialog open onClose={onClose} title="Edit patient" wide
      footer={<Button variant="primary" disabled={pending} onClick={() => run(() => updatePatient(p.id, {
        name: f.name, phone: f.phone, age: f.age ? Number(f.age) : null, sex: f.sex || null, guardian: f.guardian || null, area: f.area || null,
        alerts: f.alertsText.split(",").map((x) => x.trim()), medicines: f.medicines || null, referredBy: f.referredBy || null,
      }), onClose)}>Save</Button>}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name"><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Mobile"><input className="input tnum" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label="Age"><input className="input tnum" inputMode="numeric" value={f.age} onChange={(e) => set("age", e.target.value.replace(/\D/g, ""))} /></Field>
        <div><p className="text-[13px] font-medium text-ink-2 mb-1.5">Gender</p><Choice value={f.sex ?? ""} onChange={(v) => set("sex", v)} options={[{ value: "M", label: "Male" }, { value: "F", label: "Female" }, { value: "O", label: "Other" }]} /></div>
        <Field label="Area"><input className="input" value={f.area ?? ""} onChange={(e) => set("area", e.target.value)} /></Field>
        <Field label="Guardian"><input className="input" value={f.guardian ?? ""} onChange={(e) => set("guardian", e.target.value)} /></Field>
        <Field label="Medical alerts" hint="Separate with commas. These show in red everywhere." className="sm:col-span-2"><input className="input" value={f.alertsText} onChange={(e) => set("alertsText", e.target.value)} placeholder="e.g. Diabetic, Allergic to penicillin" /></Field>
        <Field label="Medicines they take" className="sm:col-span-2"><input className="input" value={f.medicines ?? ""} onChange={(e) => set("medicines", e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}

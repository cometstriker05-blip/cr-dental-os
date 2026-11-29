"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Choice, useAction } from "@/components/client";
import { Badge, Button, Card, CardHeader, Field } from "@/components/ui";
import { addStaff, removeStaff, saveClinic, saveDoctor, saveFees, saveMedicines } from "./actions";

type Doctor = { id: number; name: string; qualifications: string; regNo: string };
type Med = { name: string; short: string; dose: string; days: string; group: string | null };

export function SettingsForms({ clinic, doctors, fees, meds, staff, status }: {
  clinic: { name: string; address: string; phone: string; emergencyPhone: string; gstin: string; openTimes: string; slotMinutes: number };
  doctors: Doctor[]; fees: { id: number; name: string; fee: number }[]; meds: Med[];
  staff: { id: number; name: string; email: string; role: string }[];
  status: { whatsapp: boolean; ai: boolean; bridge: boolean; reminders: boolean };
}) {
  const { run, pending } = useAction();
  const [c, setC] = useState(clinic);
  const [docs, setDocs] = useState(doctors);
  const [feeRows, setFeeRows] = useState(fees.map(({ name, fee }) => ({ name, fee })));
  const [medRows, setMedRows] = useState(meds);
  const [nu, setNu] = useState({ name: "", email: "", role: "reception" as "reception" | "doctor" | "admin", password: "" });

  return (
    <div className="grid gap-5 max-w-[860px]">
      <Card>
        <CardHeader title="Connections" />
        <div className="px-5 pb-5 grid sm:grid-cols-2 gap-3 text-[13.5px]">
          {[
            ["WhatsApp", status.whatsapp, "Sending from the clinic's WhatsApp number", "Simulator: messages show in the WhatsApp screen only"],
            ["Handwriting reader", status.ai, "Reads the doctor's writing (Google Cloud, Mumbai)", "Not connected: the doctor types notes"],
            ["X-ray PC bridge", status.bridge, "Ready for the X-ray computer to send images", "Not set up"],
            ["Daily reminders", status.reminders, "Reminders go out every evening for the next day", "Not scheduled yet"],
          ].map(([label, on, yes, no]) => (
            <div key={label as string} className="rounded-xl border border-line px-4 py-3">
              <div className="flex items-center justify-between gap-2"><span className="font-medium">{label}</span><Badge tone={on ? "green" : "neutral"}>{on ? "On" : "Off"}</Badge></div>
              <p className="text-muted text-[13px] mt-0.5">{on ? yes : no}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Clinic" sub="Prints at the top of every prescription and receipt." />
        <div className="px-5 pb-5 grid sm:grid-cols-2 gap-4">
          <Field label="Clinic name"><input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
          <Field label="GSTIN" hint="Only if registered. Dental treatment itself is exempt."><input className="input" value={c.gstin} onChange={(e) => setC({ ...c, gstin: e.target.value })} /></Field>
          <Field label="Address with PIN code" className="sm:col-span-2"><input className="input" value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} /></Field>
          <Field label="Clinic phone"><input className="input" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></Field>
          <Field label="Emergency number" hint="Required on prescriptions."><input className="input" value={c.emergencyPhone} onChange={(e) => setC({ ...c, emergencyPhone: e.target.value })} /></Field>
          <Field label="Opening hours" hint="24-hour time, e.g. 09:30-13:00, 16:00-20:30"><input className="input" value={c.openTimes} onChange={(e) => setC({ ...c, openTimes: e.target.value })} /></Field>
          <Field label="Appointment length (minutes)"><input className="input" inputMode="numeric" value={c.slotMinutes} onChange={(e) => setC({ ...c, slotMinutes: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></Field>
        </div>
        <div className="px-5 pb-5"><Button variant="primary" disabled={pending} onClick={() => run(() => saveClinic(c))}>Save clinic</Button></div>
      </Card>

      {docs.map((d, i) => (
        <Card key={d.id}>
          <CardHeader title={docs.length > 1 ? `Doctor ${i + 1}` : "Doctor"} sub="Name, qualifications and registration number are required on every prescription." />
          <div className="px-5 pb-5 grid sm:grid-cols-2 gap-4">
            <Field label="Name as it should print"><input className="input" value={d.name} onChange={(e) => setDocs(docs.map((x) => x.id === d.id ? { ...x, name: e.target.value } : x))} /></Field>
            <Field label="Dental Council registration number"><input className="input" value={d.regNo} onChange={(e) => setDocs(docs.map((x) => x.id === d.id ? { ...x, regNo: e.target.value } : x))} /></Field>
            <Field label="Qualifications" className="sm:col-span-2"><input className="input" value={d.qualifications} onChange={(e) => setDocs(docs.map((x) => x.id === d.id ? { ...x, qualifications: e.target.value } : x))} /></Field>
          </div>
          <div className="px-5 pb-5"><Button variant="primary" disabled={pending} onClick={() => run(() => saveDoctor(d.id, d))}>Save doctor</Button></div>
        </Card>
      ))}

      <Card>
        <CardHeader title="Fee list" sub="The doctor picks from these; reception bills from them." />
        <div className="px-5 pb-3 grid gap-2">
          {feeRows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_120px_40px] gap-2">
              <input className="input" value={r.name} onChange={(e) => setFeeRows(feeRows.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <input className="input tnum text-right" inputMode="numeric" value={r.fee} onChange={(e) => setFeeRows(feeRows.map((x, j) => j === i ? { ...x, fee: Number(e.target.value.replace(/\D/g, "")) || 0 } : x))} />
              <button onClick={() => setFeeRows(feeRows.filter((_, j) => j !== i))} aria-label="Remove" className="h-10 w-10 grid place-items-center rounded-lg text-muted hover:text-red hover:bg-sunken"><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
        <div className="px-5 pb-5 flex gap-2">
          <Button onClick={() => setFeeRows([...feeRows, { name: "", fee: 0 }])}><Plus size={15} />Add</Button>
          <Button variant="primary" disabled={pending} onClick={() => run(() => saveFees(feeRows))}>Save fee list</Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Medicines" sub="The doctor's usual medicines with default dose and days. Group helps the allergy check (penicillin, nsaid)." />
        <div className="px-5 pb-3 grid gap-2">
          {medRows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_40px] gap-2">
              <input className="input" value={r.name} onChange={(e) => setMedRows(medRows.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="Tab. Name strength" />
              <input className="input" value={r.dose} onChange={(e) => setMedRows(medRows.map((x, j) => j === i ? { ...x, dose: e.target.value } : x))} placeholder="1-0-1" />
              <input className="input" value={r.days} onChange={(e) => setMedRows(medRows.map((x, j) => j === i ? { ...x, days: e.target.value } : x))} placeholder="5 days" />
              <input className="input" value={r.group ?? ""} onChange={(e) => setMedRows(medRows.map((x, j) => j === i ? { ...x, group: e.target.value } : x))} placeholder="Group" />
              <button onClick={() => setMedRows(medRows.filter((_, j) => j !== i))} aria-label="Remove" className="h-10 w-10 grid place-items-center rounded-lg text-muted hover:text-red hover:bg-sunken"><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
        <div className="px-5 pb-5 flex gap-2">
          <Button onClick={() => setMedRows([...medRows, { name: "", short: "", dose: "", days: "", group: null }])}><Plus size={15} />Add</Button>
          <Button variant="primary" disabled={pending} onClick={() => run(() => saveMedicines(medRows))}>Save medicines</Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Staff" sub="Each person signs in with their own email." />
        <div className="border-y border-line divide-y divide-line">
          {staff.map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-5 py-3">
              <div className="flex-1 min-w-0"><p className="font-medium">{u.name}</p><p className="text-[13px] text-muted truncate">{u.email}</p></div>
              <Badge>{u.role === "reception" ? "Reception" : u.role === "doctor" ? "Doctor" : "Admin"}</Badge>
              <button onClick={() => run(() => removeStaff(u.id))} aria-label={`Remove ${u.name}`} className="h-8 w-8 grid place-items-center rounded-lg text-muted hover:text-red hover:bg-sunken"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
        <div className="px-5 py-4 grid sm:grid-cols-2 gap-3">
          <Field label="Name"><input className="input" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /></Field>
          <Field label="Email"><input className="input" type="email" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} /></Field>
          <Field label="Starting password" hint="At least 8 characters. They can change it later."><input className="input" type="text" autoComplete="new-password" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} /></Field>
          <div><p className="text-[13px] font-medium text-ink-2 mb-1.5">Role</p><Choice value={nu.role} onChange={(v) => setNu({ ...nu, role: v })} options={[{ value: "reception", label: "Reception" }, { value: "doctor", label: "Doctor" }, { value: "admin", label: "Admin" }]} /></div>
        </div>
        <div className="px-5 pb-5"><Button variant="primary" disabled={pending} onClick={() => run(() => addStaff({ ...nu, doctorId: docs[0]?.id ?? null }), () => setNu({ name: "", email: "", role: "reception", password: "" }))}>Add person</Button></div>
      </Card>
    </div>
  );
}

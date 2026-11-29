import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { RxItem, WorkItem } from "./db/schema";

const C = { ink: "#1b1b19", muted: "#6c6b66", line: "#dcdad4", brand: "#134e4a" };
const st = StyleSheet.create({
  page: { paddingTop: 30, paddingBottom: 40, paddingHorizontal: 34, fontSize: 10, fontFamily: "Helvetica", color: C.ink, lineHeight: 1.4 },
  head: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1.5, borderBottomColor: C.brand, paddingBottom: 10, marginBottom: 12 },
  clinic: { fontSize: 15, fontFamily: "Helvetica-Bold", color: C.brand, lineHeight: 1.1, marginBottom: 4 },
  small: { fontSize: 8.5, color: C.muted },
  bold: { fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row", justifyContent: "space-between" },
  label: { fontSize: 8, color: C.muted, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 1 },
  block: { marginBottom: 8 },
  rx: { fontSize: 20, fontFamily: "Helvetica-Bold", color: C.brand, lineHeight: 1, marginTop: 6, marginBottom: 10 },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.line, paddingBottom: 4, marginBottom: 2, fontSize: 8.5, color: C.muted },
  tr: { flexDirection: "row", paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: C.line },
  foot: { position: "absolute", bottom: 22, left: 34, right: 34, fontSize: 7.5, color: C.muted, textAlign: "center" },
});

export type Letterhead = {
  clinic: { name: string; address: string; phone: string; emergencyPhone: string; gstin?: string | null };
  doctor?: { name: string; qualifications: string; regNo: string } | null;
};

function Head({ lh, right }: { lh: Letterhead; right?: React.ReactNode }) {
  return (
    <View style={st.head}>
      <View style={{ maxWidth: "58%" }}>
        <Text style={st.clinic}>{lh.clinic.name}</Text>
        <Text style={st.small}>{lh.clinic.address}</Text>
        <Text style={st.small}>Phone {lh.clinic.phone} · Emergency {lh.clinic.emergencyPhone}</Text>
      </View>
      <View style={{ alignItems: "flex-end", maxWidth: "40%" }}>{right}</View>
    </View>
  );
}

function DoctorBlock({ d }: { d: Letterhead["doctor"] }) {
  if (!d) return null;
  return (
    <>
      <Text style={[st.bold, { fontSize: 11 }]}>{d.name}</Text>
      <Text style={[st.small, { textAlign: "right" }]}>{d.qualifications}</Text>
      <Text style={st.small}>Reg. No. {d.regNo}</Text>
    </>
  );
}

export async function prescriptionPdf(lh: Letterhead, v: {
  patient: { name: string; age: number | null; sex: string | null; opNo: string | null; phone: string };
  date: string; complaint: string; findings: string; treatment: string; advice: string; nextVisit: string; rx: RxItem[]; signedAt: string;
}) {
  const sex = v.patient.sex === "M" ? "Male" : v.patient.sex === "F" ? "Female" : v.patient.sex ? "Other" : "";
  return renderToBuffer(
    <Document title={`Prescription ${v.patient.name}`} author={lh.doctor?.name ?? lh.clinic.name}>
      <Page size="A5" style={st.page}>
        <Head lh={lh} right={<DoctorBlock d={lh.doctor} />} />
        <View style={[st.row, { marginBottom: 12 }]}>
          <Text><Text style={st.bold}>{v.patient.name}</Text>{[v.patient.age != null ? `  ·  ${v.patient.age} yrs` : "", sex ? `  ·  ${sex}` : "", v.patient.opNo ? `  ·  ${v.patient.opNo}` : ""].join("")}</Text>
          <Text>Date: {v.date}</Text>
        </View>
        {v.complaint ? <View style={st.block}><Text style={st.label}>Complaint</Text><Text>{v.complaint}</Text></View> : null}
        {v.findings ? <View style={st.block}><Text style={st.label}>Findings / diagnosis</Text><Text>{v.findings}</Text></View> : null}
        {v.treatment ? <View style={st.block}><Text style={st.label}>Treatment done</Text><Text>{v.treatment}</Text></View> : null}
        <Text style={st.rx}>Rx</Text>
        {v.rx.length ? (
          <View>
            <View style={st.th}><Text style={{ width: "6%" }}>#</Text><Text style={{ width: "50%" }}>Medicine</Text><Text style={{ width: "28%" }}>Dose</Text><Text style={{ width: "16%" }}>Duration</Text></View>
            {v.rx.map((r, i) => (
              <View key={i} style={st.tr}>
                <Text style={{ width: "6%" }}>{i + 1}</Text><Text style={[st.bold, { width: "50%" }]}>{r.drug}</Text><Text style={{ width: "28%" }}>{r.dose}</Text><Text style={{ width: "16%" }}>{r.days}</Text>
              </View>
            ))}
          </View>
        ) : <Text style={{ color: C.muted }}>No medicines prescribed.</Text>}
        {v.advice ? <View style={[st.block, { marginTop: 10 }]}><Text style={st.label}>Advice</Text><Text>{v.advice}</Text></View> : null}
        {v.nextVisit ? <View style={[st.block, { marginTop: v.advice ? 0 : 10 }]}><Text style={st.label}>Next visit</Text><Text>{v.nextVisit}</Text></View> : null}
        <View style={{ marginTop: 24, alignItems: "flex-end" }}>
          <Text style={[st.bold, { fontSize: 10.5 }]}>{lh.doctor?.name}</Text>
          <Text style={st.small}>Reg. No. {lh.doctor?.regNo}</Text>
          <Text style={st.small}>Signed electronically on {v.signedAt}</Text>
        </View>
        <Text style={st.foot} fixed>Valid with the doctor's registration number above. For emergencies call {lh.clinic.emergencyPhone}.</Text>
      </Page>
    </Document>,
  );
}

const rs = (n: number) => "Rs. " + Math.round(n).toLocaleString("en-IN");

export async function receiptPdf(lh: Letterhead, r: {
  receiptNo: string; date: string; patient: { name: string; opNo: string | null; phone: string };
  items: WorkItem[]; amount: number; method: string; paidBefore: number; charged: number; balance: number;
}) {
  return renderToBuffer(
    <Document title={`Receipt ${r.receiptNo}`} author={lh.clinic.name}>
      <Page size="A5" style={st.page}>
        <Head lh={lh} right={<>
          <Text style={[st.bold, { fontSize: 12, lineHeight: 1.2, marginBottom: 2 }]}>Receipt {r.receiptNo}</Text>
          <Text style={st.small}>{r.date}</Text>
          {lh.doctor && <Text style={st.small}>{lh.doctor.name} · Reg. No. {lh.doctor.regNo}</Text>}
          {lh.clinic.gstin ? <Text style={st.small}>GSTIN {lh.clinic.gstin}</Text> : null}
        </>} />
        <Text style={{ marginBottom: 12 }}><Text style={st.bold}>{r.patient.name}</Text>{r.patient.opNo ? `  ·  ${r.patient.opNo}` : ""}  ·  {r.patient.phone}</Text>
        <View style={st.th}><Text style={{ width: "14%" }}>Tooth</Text><Text style={{ width: "62%" }}>Treatment</Text><Text style={{ width: "24%", textAlign: "right" }}>Amount</Text></View>
        {r.items.map((w, i) => (
          <View key={i} style={st.tr}><Text style={{ width: "14%" }}>{w.tooth || "-"}</Text><Text style={{ width: "62%" }}>{w.procedure}</Text><Text style={{ width: "24%", textAlign: "right" }}>{rs(w.fee)}</Text></View>
        ))}
        <View style={{ marginTop: 10, marginLeft: "45%" }}>
          {[["Treatment total", rs(r.charged)], ["Paid earlier", rs(r.paidBefore)]].map(([k, v]) => (
            <View key={k} style={[st.row, { paddingVertical: 2 }]}><Text style={{ color: C.muted }}>{k}</Text><Text>{v}</Text></View>
          ))}
          <View style={[st.row, { paddingVertical: 4, borderTopWidth: 1, borderTopColor: C.line, marginTop: 3 }]}><Text style={st.bold}>Paid now ({r.method})</Text><Text style={st.bold}>{rs(r.amount)}</Text></View>
          <View style={[st.row, { paddingVertical: 2 }]}><Text style={{ color: C.muted }}>Balance</Text><Text>{rs(Math.max(0, r.balance))}</Text></View>
        </View>
        <Text style={[st.small, { marginTop: 18 }]}>Dental treatment is exempt from GST.</Text>
        <Text style={st.foot} fixed>Thank you. Keep this receipt for your records.</Text>
      </Page>
    </Document>,
  );
}

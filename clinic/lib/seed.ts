import bcrypt from "bcryptjs";
import * as s from "./db/schema";
import { addDays, todayIso } from "./time";

/**
 * First run fills a demo clinic: one doctor, three staff logins, a few sample
 * patients booked for today. Everything here is made up.
 *
 * Demo logins (local and demo deployments only; production sets SEED_PASSWORD):
 *   reception@demo.clinic   doctor@demo.clinic   admin@demo.clinic
 *   password: value of SEED_PASSWORD, or "demo-2026" when running locally
 */
export async function seedIfEmpty(root: any) {
  const existing = await root.select({ id: s.clinic.id }).from(s.clinic).limit(1);
  if (existing.length) return;
  await root.transaction((db: any) => fill(db));
}

async function fill(db: any) {

  const password = process.env.SEED_PASSWORD || (process.env.DATABASE_URL ? null : "demo-2026");
  if (!password) throw new Error("Set SEED_PASSWORD before the first start so the demo logins get a password");
  const hash = await bcrypt.hash(password, 10);

  await db.insert(s.clinic).values({
    id: 1, name: "Demo Dental Care", address: "12, 2nd Main Road, Velachery, Chennai 600042",
    phone: "044 4000 0000", emergencyPhone: "90000 00000", nextOp: 1101, nextReceipt: 2401,
  });
  const [doc] = await db.insert(s.doctors).values({
    name: "Dr. A. Kumar", qualifications: "BDS, MDS (Conservative Dentistry & Endodontics)", regNo: "TN-00000 (sample)",
  }).returning();
  await db.insert(s.users).values([
    { name: "Priya", email: "reception@demo.clinic", passwordHash: hash, role: "reception" },
    { name: "Dr. A. Kumar", email: "doctor@demo.clinic", passwordHash: hash, role: "doctor", doctorId: doc.id },
    { name: "Clinic admin", email: "admin@demo.clinic", passwordHash: hash, role: "admin" },
  ]);

  await db.insert(s.medicines).values([
    { name: "Cap. Amoxicillin 500 mg", short: "amox", dose: "1-0-1", days: "5 days", group: "penicillin" },
    { name: "Tab. Amoxicillin-Clavulanate 625 mg", short: "augmentin", dose: "1-0-1", days: "5 days", group: "penicillin" },
    { name: "Tab. Azithromycin 500 mg", short: "azithro", dose: "1-0-0", days: "3 days" },
    { name: "Tab. Metronidazole 400 mg", short: "metro", dose: "1-1-1", days: "5 days" },
    { name: "Cap. Clindamycin 300 mg", short: "clinda", dose: "1-1-1", days: "5 days" },
    { name: "Tab. Ibuprofen 400 mg", short: "ibu", dose: "1-0-1 after food", days: "3 days", group: "nsaid" },
    { name: "Tab. Aceclofenac-Paracetamol 100/325", short: "aceclo", dose: "1-0-1 after food", days: "3 days", group: "nsaid" },
    { name: "Tab. Ketorolac 10 mg", short: "ketorol", dose: "SOS for pain", days: "3 days", group: "nsaid" },
    { name: "Tab. Paracetamol 650 mg", short: "pcm", dose: "1-1-1 after food", days: "3 days" },
    { name: "Cap. Pantoprazole 40 mg", short: "panto", dose: "1-0-0 before food", days: "5 days" },
    { name: "Chlorhexidine 0.2% mouthwash", short: "chx", dose: "10 ml rinse 1-0-1", days: "7 days" },
    { name: "Benzocaine oral gel", short: "gel", dose: "Apply 3 times a day", days: "5 days" },
  ]);

  await db.insert(s.procedures).values([
    { name: "Consultation", fee: 300 }, { name: "Scaling & polishing", fee: 1500 }, { name: "Composite filling", fee: 1500 },
    { name: "Root canal (anterior)", fee: 4500 }, { name: "Root canal (molar)", fee: 6500 }, { name: "Pulpectomy (child)", fee: 2500 },
    { name: "Extraction", fee: 1200 }, { name: "Surgical extraction", fee: 4000 }, { name: "PFM crown", fee: 6000 },
    { name: "Zirconia crown", fee: 12000 }, { name: "IOPA X-ray", fee: 200 }, { name: "Teeth whitening", fee: 8000 },
  ]);

  const today = todayIso();
  const pts = await db.insert(s.patients).values([
    { opNo: "OP-1043", name: "Ramesh K", phone: "9840011223", age: 46, sex: "M", area: "Velachery", alerts: ["Diabetic (on Metformin)"], medicines: "Metformin 500 mg", consentAt: new Date() },
    { opNo: "OP-1102", name: "Meena S", phone: "9841044556", age: 34, sex: "F", area: "Madipakkam", alerts: [], consentAt: new Date() },
    { opNo: "OP-0987", name: "Lakshmi R", phone: "9444077889", age: 58, sex: "F", area: "Adambakkam", alerts: ["High BP"], medicines: "Amlodipine 5 mg", consentAt: new Date() },
    { name: "Arjun V", phone: "9791022334", age: 8, sex: "M", guardian: "Divya (mother)", area: "Pallikaranai", alerts: ["Allergic to penicillin"], consentAt: new Date() },
    { name: "Suresh T", phone: "9962055667" },
  ]).returning();
  const [ramesh, meena, lakshmi, arjun, suresh] = pts;

  const appts = await db.insert(s.appointments).values([
    { patientId: ramesh.id, doctorId: doc.id, date: today, time: "09:30", reason: "Root canal, 2nd sitting", status: "arrived", arrivedAt: new Date() },
    { patientId: meena.id, doctorId: doc.id, date: today, time: "10:00", reason: "Scaling", status: "confirmed" },
    { patientId: lakshmi.id, doctorId: doc.id, date: today, time: "11:30", reason: "Crown fitting", status: "confirmed" },
    { patientId: arjun.id, doctorId: doc.id, date: today, time: "12:00", reason: "Tooth pain", status: "requested", formToken: "demoArjunForm0000000001" },
    { patientId: suresh.id, doctorId: doc.id, date: today, time: "18:30", reason: "Scaling", status: "awaiting_form", formToken: "demoSureshForm000000001" },
    { patientId: meena.id, doctorId: doc.id, date: addDays(today, 1), time: "17:00", reason: "Filling", status: "confirmed" },
  ]).returning();

  await db.insert(s.intakeForms).values({
    appointmentId: appts[3].id, patientId: arjun.id, filledBy: "patient",
    data: { name: "Arjun V", age: 8, sex: "M", guardian: "Divya (mother)", area: "Pallikaranai", complaint: "Pain in lower left back tooth for 3 days", conditions: ["Allergic to any medicine"], allergyDetail: "Penicillin", medicines: "None", consent: true },
  });

  // An earlier sitting for Ramesh so his record and balance aren't empty.
  const [v] = await db.insert(s.visits).values({
    patientId: ramesh.id, doctorId: doc.id, complaint: "Pain in lower left back tooth", findings: "36 deep caries, tender on percussion",
    treatment: "36 access opening, working length", nextVisit: "Cleaning & shaping in 1 week", status: "signed", signedAt: new Date(Date.now() - 7 * 86400000), docToken: "demoRameshRx00000000001",
    rx: [{ drug: "Tab. Ibuprofen 400 mg", dose: "1-0-1 after food", days: "3 days" }],
    work: [{ tooth: "36", procedure: "Root canal (molar)", fee: 6500 }, { tooth: "36", procedure: "IOPA X-ray", fee: 200 }],
    createdAt: new Date(Date.now() - 7 * 86400000),
  }).returning();
  await db.insert(s.payments).values({ patientId: ramesh.id, visitId: v.id, receiptNo: "R-2399", amount: 3000, method: "UPI", docToken: "demoRameshReceipt000001", createdAt: new Date(Date.now() - 7 * 86400000) });
  await db.insert(s.labOrders).values([
    { patientId: lakshmi.id, work: "PFM crown", teeth: "26", shade: "A2", lab: "Precision Dental Lab", sentOn: addDays(today, -6), dueOn: today, status: "received" },
  ]);

  const msg = (p: any, body: string, extra: Partial<typeof s.messages.$inferInsert> = {}) =>
    ({ patientId: p.id, phone: p.phone, direction: "out", body, status: "simulated", ...extra });
  await db.insert(s.messages).values([
    msg(meena, `Your appointment is confirmed: today, 10:00 am, Scaling, with Dr. A. Kumar.`),
    msg(arjun, `Hi! Thanks for calling Demo Dental Care. To book Arjun's visit (today, 12:00 pm), please fill in a few details. It takes about a minute.`, { link: "/f/demoArjunForm0000000001" }),
    { patientId: arjun.id, phone: arjun.phone, direction: "in", body: "Form submitted", status: "simulated" },
    msg(suresh, `Hi Suresh! Thanks for calling Demo Dental Care. To book your visit (today, 6:30 pm), please fill in a few details. It takes about a minute.`, { link: "/f/demoSureshForm000000001" }),
  ]);
}

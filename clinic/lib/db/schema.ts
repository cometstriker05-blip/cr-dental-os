import { boolean, customType, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (v) => Buffer.from(v),
});

const created = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

/** One row: what prints on every prescription and receipt. */
export const clinic = pgTable("clinic", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  address: text("address").notNull(),
  phone: text("phone").notNull(),
  emergencyPhone: text("emergency_phone").notNull(),
  gstin: text("gstin"),
  opPrefix: text("op_prefix").notNull().default("OP"),
  nextOp: integer("next_op").notNull().default(1001),
  nextReceipt: integer("next_receipt").notNull().default(1),
  openTimes: text("open_times").notNull().default("09:30-13:00,16:00-20:30"),
  slotMinutes: integer("slot_minutes").notNull().default(30),
});

export const doctors = pgTable("doctors", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  qualifications: text("qualifications").notNull(),
  regNo: text("reg_no").notNull(),
  active: boolean("active").notNull().default(true),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "reception", "doctor"] }).notNull(),
  doctorId: integer("doctor_id").references(() => doctors.id),
  createdAt: created(),
});

export const patients = pgTable("patients", {
  id: serial("id").primaryKey(),
  opNo: text("op_no").unique(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  age: integer("age"),
  sex: text("sex"),
  guardian: text("guardian"),
  area: text("area"),
  referredBy: text("referred_by"),
  alerts: jsonb("alerts").$type<string[]>().notNull().default([]),
  medicines: text("medicines"),
  consentAt: timestamp("consent_at", { withTimezone: true }),
  createdAt: created(),
});

/**
 * Status: awaiting_form → requested → confirmed → arrived → in_chair → done
 * plus cancelled and no_show.
 */
export const appointments = pgTable("appointments", {
  id: serial("id").primaryKey(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  doctorId: integer("doctor_id").references(() => doctors.id),
  date: text("date").notNull(), // YYYY-MM-DD, clinic time
  time: text("time").notNull(), // HH:MM, 24h
  reason: text("reason").notNull(),
  status: text("status").notNull(),
  formToken: text("form_token").unique(),
  note: text("note"),
  remindedAt: timestamp("reminded_at", { withTimezone: true }),
  arrivedAt: timestamp("arrived_at", { withTimezone: true }),
  createdAt: created(),
});

export const intakeForms = pgTable("intake_forms", {
  id: serial("id").primaryKey(),
  appointmentId: integer("appointment_id").notNull().references(() => appointments.id),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  filledBy: text("filled_by").notNull(), // patient | reception
  submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
});

export type RxItem = { drug: string; dose: string; days: string; note?: string };
export type WorkItem = { tooth?: string; procedure: string; fee: number };

export const visits = pgTable("visits", {
  id: serial("id").primaryKey(),
  appointmentId: integer("appointment_id").references(() => appointments.id),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  doctorId: integer("doctor_id").references(() => doctors.id),
  complaint: text("complaint").notNull().default(""),
  findings: text("findings").notNull().default(""),
  treatment: text("treatment").notNull().default(""),
  advice: text("advice").notNull().default(""),
  nextVisit: text("next_visit").notNull().default(""),
  rx: jsonb("rx").$type<RxItem[]>().notNull().default([]),
  work: jsonb("work").$type<WorkItem[]>().notNull().default([]),
  ink: bytea("ink"),
  status: text("status").notNull().default("draft"), // draft | signed
  signedAt: timestamp("signed_at", { withTimezone: true }),
  docToken: text("doc_token").unique(),
  createdAt: created(),
});

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  visitId: integer("visit_id").references(() => visits.id),
  receiptNo: text("receipt_no").notNull().unique(),
  amount: integer("amount").notNull(),
  method: text("method").notNull(), // UPI | Cash | Card
  docToken: text("doc_token").unique(),
  createdAt: created(),
});

export const labOrders = pgTable("lab_orders", {
  id: serial("id").primaryKey(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  visitId: integer("visit_id").references(() => visits.id),
  work: text("work").notNull(),
  teeth: text("teeth"),
  shade: text("shade"),
  lab: text("lab").notNull(),
  sentOn: text("sent_on").notNull(),
  dueOn: text("due_on"),
  status: text("status").notNull().default("sent"), // sent | received | fitted
  createdAt: created(),
});

export const images = pgTable("images", {
  id: serial("id").primaryKey(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  visitId: integer("visit_id").references(() => visits.id),
  label: text("label").notNull(),
  source: text("source").notNull(), // camera | xray-pc | upload
  mime: text("mime").notNull(),
  data: bytea("data").notNull(),
  createdAt: created(),
});

export type WaButton = { id: string; title: string };

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  patientId: integer("patient_id").references(() => patients.id),
  phone: text("phone").notNull(),
  direction: text("direction").notNull(), // out | in | event
  body: text("body").notNull(),
  docName: text("doc_name"),
  docUrl: text("doc_url"),
  link: text("link"),
  buttons: jsonb("buttons").$type<WaButton[]>(),
  context: jsonb("context").$type<Record<string, unknown>>(),
  waId: text("wa_id"),
  status: text("status").notNull().default("sent"), // simulated | sent | delivered | read | failed
  error: text("error"),
  createdAt: created(),
});

export const medicines = pgTable("medicines", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  short: text("short").notNull(),
  dose: text("dose").notNull(),
  days: text("days").notNull(),
  group: text("group"), // e.g. penicillin, nsaid — for allergy checks
});

export const procedures = pgTable("procedures", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  fee: integer("fee").notNull(),
});

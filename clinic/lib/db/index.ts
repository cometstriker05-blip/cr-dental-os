import "server-only";
import * as schema from "./schema";

/**
 * Production uses Postgres (DATABASE_URL). Without it, an embedded Postgres (PGlite)
 * keeps data in .data/ so the app runs on a laptop with nothing installed.
 */
type DB = ReturnType<typeof import("drizzle-orm/postgres-js").drizzle<typeof schema>>;

const g = globalThis as unknown as { __db?: Promise<DB> };

async function open(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  let db: DB;
  let exec: (sql: string) => Promise<unknown>;
  if (url) {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const postgres = (await import("postgres")).default;
    const client = postgres(url, { prepare: false, max: 5 });
    db = drizzle(client, { schema });
    exec = (sql) => client.unsafe(sql);
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    // Kept outside the project folder so the dev server's file watcher doesn't react to every write.
    const dir = process.env.LOCAL_DATA_DIR || (await import("node:os")).homedir() + "/.dental-os-clinic";
    (await import("node:fs")).mkdirSync(dir, { recursive: true });
    const client = new PGlite(dir + "/pg");
    db = drizzle(client, { schema }) as unknown as DB;
    exec = (sql) => client.exec(sql);
  }
  await exec(DDL);
  const { seedIfEmpty } = await import("../seed");
  await seedIfEmpty(db);
  return db;
}

export function getDb(): Promise<DB> {
  if (!g.__db) g.__db = open().catch((e) => { g.__db = undefined; throw e; });
  return g.__db;
}

export { schema };

const DDL = `
create table if not exists clinic (
  id integer primary key, name text not null, address text not null, phone text not null,
  emergency_phone text not null, gstin text, op_prefix text not null default 'OP',
  next_op integer not null default 1001, next_receipt integer not null default 1,
  open_times text not null default '09:30-13:00,16:00-20:30', slot_minutes integer not null default 30
);
create table if not exists doctors (
  id serial primary key, name text not null, qualifications text not null, reg_no text not null,
  active boolean not null default true
);
create table if not exists users (
  id serial primary key, name text not null, email text not null unique, password_hash text not null,
  role text not null, doctor_id integer references doctors(id), created_at timestamptz not null default now()
);
create table if not exists patients (
  id serial primary key, op_no text unique, name text not null, phone text not null, age integer, sex text,
  guardian text, area text, referred_by text, alerts jsonb not null default '[]', medicines text,
  consent_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists patients_phone on patients(phone);
create table if not exists appointments (
  id serial primary key, patient_id integer not null references patients(id), doctor_id integer references doctors(id),
  date text not null, time text not null, reason text not null, status text not null, form_token text unique,
  note text, reminded_at timestamptz, arrived_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists appointments_date on appointments(date);
create index if not exists appointments_patient on appointments(patient_id);
create table if not exists intake_forms (
  id serial primary key, appointment_id integer not null references appointments(id),
  patient_id integer not null references patients(id), data jsonb not null, filled_by text not null,
  submitted_at timestamptz not null default now()
);
create table if not exists visits (
  id serial primary key, appointment_id integer references appointments(id), patient_id integer not null references patients(id),
  doctor_id integer references doctors(id), complaint text not null default '', findings text not null default '',
  treatment text not null default '', advice text not null default '', next_visit text not null default '',
  rx jsonb not null default '[]', work jsonb not null default '[]', ink bytea, status text not null default 'draft',
  signed_at timestamptz, doc_token text unique, created_at timestamptz not null default now()
);
create index if not exists visits_patient on visits(patient_id);
create table if not exists payments (
  id serial primary key, patient_id integer not null references patients(id), visit_id integer references visits(id),
  receipt_no text not null unique, amount integer not null, method text not null, doc_token text unique,
  created_at timestamptz not null default now()
);
create index if not exists payments_patient on payments(patient_id);
create table if not exists lab_orders (
  id serial primary key, patient_id integer not null references patients(id), visit_id integer references visits(id),
  work text not null, teeth text, shade text, lab text not null, sent_on text not null, due_on text,
  status text not null default 'sent', created_at timestamptz not null default now()
);
create table if not exists images (
  id serial primary key, patient_id integer not null references patients(id), visit_id integer references visits(id),
  label text not null, source text not null, mime text not null, data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists images_patient on images(patient_id);
create table if not exists messages (
  id serial primary key, patient_id integer references patients(id), phone text not null, direction text not null,
  body text not null, doc_name text, doc_url text, link text, buttons jsonb, context jsonb, wa_id text,
  status text not null default 'sent', error text, created_at timestamptz not null default now()
);
create index if not exists messages_phone on messages(phone);
create index if not exists messages_wa on messages(wa_id);
create table if not exists medicines (
  id serial primary key, name text not null, short text not null, dose text not null, days text not null, "group" text
);
create table if not exists procedures (id serial primary key, name text not null, fee integer not null);
`;

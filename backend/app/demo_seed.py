"""
Fills an EMPTY database with a realistic demo clinic, for sales demos and
screenshots. Never run this against a live clinic's database.

    python -m app.demo_seed            # refuses if any patients exist
    python -m app.demo_seed --force    # adds demo data anyway (dev only)
    python -m app.demo_seed --today    # before a demo: make today look like a live clinic day

Demo staff sign in with password Demo-2026 (e.g. anitha@demo.dentalos.in).
The clinic is a made-up practice, "Demo Dental Care", for showing Dental OS to prospects.
Deterministic (seeded RNG) so every demo looks the same.
"""
import itertools
import random
import sys
from collections import Counter
from datetime import date, datetime, time, timedelta

from sqlalchemy import and_, or_

from app.database import Base, SessionLocal, engine
from app import models
from app.auth import hash_password
from app.clock import clinic_now, clinic_to_utc
from app.routers.billing_router import _generate_invoice_number, _recalc_invoice

DEMO_PASSWORD = "Demo-2026"
rng = random.Random(2026)

DOCTORS = [
    ("Dr. Anitha Rao", "anitha@demo.dentalos.in", "Endodontics", "BDS, MDS (Endodontics)", "TN-18342"),
    ("Dr. Karthik Subramanian", "karthik@demo.dentalos.in", "Implantology", "BDS, MDS (Prosthodontics)", "TN-20917"),
    ("Dr. Meera Iyer", "meera@demo.dentalos.in", "Orthodontics", "BDS, MDS (Orthodontics)", "TN-22451"),
]
FIRST = ["Priya", "Lakshmi", "Arun", "Karthik", "Divya", "Suresh", "Meena", "Vignesh", "Anjali", "Ramesh", "Kavya",
         "Senthil", "Deepa", "Ganesh", "Revathi", "Harish", "Nandhini", "Prakash", "Swathi", "Balaji", "Janani",
         "Murali", "Sangeetha", "Ashwin", "Keerthana", "Rajesh", "Pooja", "Vinoth", "Aishwarya", "Srinivasan"]
FEMALE = {"Priya", "Lakshmi", "Divya", "Meena", "Anjali", "Kavya", "Deepa", "Revathi", "Nandhini", "Swathi", "Janani",
          "Sangeetha", "Keerthana", "Pooja", "Aishwarya"}


def gender_for(first: str) -> str:
    return "Female" if first in FEMALE else "Male"


LAST = ["Narayanan", "Krishnan", "Ramasamy", "Iyer", "Subramaniam", "Venkatesh", "Raghavan", "Pillai", "Murugan",
        "Sundaram", "Chandrasekar", "Balakrishnan", "Gopal", "Rajan", "Srinivasan", "Natarajan"]
AREAS = ["Valasaravakkam", "Alapakkam", "Nolambur", "Porur", "Mogappair", "Anna Nagar", "Virugambakkam",
         "K.K. Nagar", "Maduravoyal", "Vadapalani", "Ashok Nagar", "Koyambedu"]
TREATMENTS = [  # (reason, minutes, price)
    ("Consultation", 20, 500), ("Scaling & polishing", 45, 1500), ("Filling", 30, 1800),
    ("Root canal", 60, 6500), ("Extraction", 30, 1500), ("Crown / bridge", 45, 8000),
    ("Implant", 90, 32000), ("Follow-up", 15, 0), ("Braces / aligners", 30, 4000), ("Denture", 45, 12000),
]
ALLERGIES = [None] * 8 + ["Penicillin", "Sulfa drugs", "Aspirin / NSAIDs"]
CONDITIONS = [None] * 6 + ["Diabetes", "Hypertension", "Diabetes, Hypertension", "Thyroid", "Asthma"]
LAB_NOTE = "Zirconia, shade A2"  # also how a refresh recognises the seed's own lab cases
COMPLAINTS = ["Tooth Pain", "Check-up / Cleaning", "Implant Consultation", "Crown / Bridge", "Broken Tooth",
              "Veneers / Smile Design", "Dentures"]
STOCK = [  # name, category, unit, qty, reorder, cost
    ("Composite resin A2", "Restorative", "syringe", 3, 5, 950), ("Lignocaine 2% cartridges", "Anaesthetic", "box", 12, 4, 680),
    ("Nitrile gloves (M)", "Consumable", "box", 2, 6, 420), ("GP points 25", "Endodontic", "pack", 9, 3, 260),
    ("Alginate impression material", "Prosthodontic", "pack", 4, 2, 540), ("Disposable masks", "Consumable", "box", 18, 5, 190),
    ("Rotary files 25/06", "Endodontic", "pack", 1, 3, 2400), ("Chlorhexidine mouthwash", "Consumable", "bottle", 14, 6, 120),
]


DEMO_CLINIC = dict(
    clinic_name="Demo Dental Care",
    tagline="Family, cosmetic & implant dentistry",
    address="Porur · Anna Nagar, Chennai",
    phone="+91 90000 00000",
    lead_doctor="Dr. Anitha Rao, MDS",
    working_hours="Mon–Sat 10:00 am – 8:30 pm",
)


def _demo_letterhead(db) -> None:
    from app.routers.clinic_router import get_profile
    profile = get_profile(db)
    for key, value in DEMO_CLINIC.items():
        setattr(profile, key, value)


def run(force: bool = False):
    from app import tenancy
    Base.metadata.create_all(bind=engine, tables=tenancy.tenant_tables())
    tenancy.ensure_control()
    db = SessionLocal()
    try:
        if db.query(models.Patient).count() and not force:
            raise SystemExit("This database already has patients. Demo data is only for empty databases (use --force in dev).")

        _demo_letterhead(db)
        now = clinic_now()
        today = now.date()

        doctors = []
        for name, email, spec, qual, reg in DOCTORS:
            u = db.query(models.User).filter(models.User.email == email).first()
            if not u:
                u = models.User(name=name, email=email, role=models.UserRole.DOCTOR, specialization=spec,
                                qualification=qual, registration_number=reg, hashed_password=hash_password(DEMO_PASSWORD),
                                phone=f"98{rng.randint(10000000, 99999999)}")
                db.add(u)
            doctors.append(u)
        if not db.query(models.User).filter(models.User.email == "desk@demo.dentalos.in").first():
            db.add(models.User(name="Revathi (Front desk)", email="desk@demo.dentalos.in", role=models.UserRole.RECEPTIONIST,
                               hashed_password=hash_password(DEMO_PASSWORD)))
        db.commit()

        patients = []
        for i in range(60):
            first, last = rng.choice(FIRST), rng.choice(LAST)
            dob = date(rng.randint(1950, 2015), rng.randint(1, 12), rng.randint(1, 28))
            if i == 0:  # someone has a birthday today, so the demo shows it
                dob = date(1988, today.month, min(today.day, 28))
            created = now - timedelta(days=rng.randint(0, 400))
            p = models.Patient(
                full_name=f"{first} {last}", phone=f"9{rng.randint(100000000, 999999999)}",
                date_of_birth=dob, gender=gender_for(first),
                address=f"{rng.choice(AREAS)}, Chennai", chief_complaint=rng.choice(COMPLAINTS),
                allergies=rng.choice(ALLERGIES), medical_history=rng.choice(CONDITIONS),
                language_preference=rng.choice(["en", "ta", "ta", "en"]),
                created_at=clinic_to_utc(created),
            )
            db.add(p)
            patients.append(p)
        db.commit()

        def slot(day: date, hour: int, minute: int):
            return datetime.combine(day, time(hour, minute))

        # Past 60 days: completed visits, a few no-shows and cancellations, most billed.
        active, dormant = patients[:48], patients[48:]
        for back in range(60, 0, -1):
            day = today - timedelta(days=back)
            if day.weekday() == 6:
                continue
            for _ in range(rng.randint(2, 6)):
                p, doc = rng.choice(active), rng.choice(doctors)
                reason, mins, price = rng.choice(TREATMENTS)
                start = slot(day, rng.choice([10, 11, 12, 17, 18, 19]), rng.choice([0, 15, 30, 45]))
                roll = rng.random()
                status = models.AppointmentStatus.COMPLETED if roll < 0.86 else (
                    models.AppointmentStatus.NO_SHOW if roll < 0.94 else models.AppointmentStatus.CANCELLED)
                appt = models.Appointment(patient_id=p.id, doctor_id=doc.id, start_time=start,
                                          end_time=start + timedelta(minutes=mins), reason=reason, status=status)
                db.add(appt)
                db.flush()
                if status == models.AppointmentStatus.COMPLETED and price:
                    _bill(db, p, appt, reason, price, clinic_to_utc(start + timedelta(minutes=mins)),
                          paid_share=1.0 if rng.random() < 0.85 else rng.choice([0.0, 0.5]))
                if status == models.AppointmentStatus.COMPLETED and rng.random() < 0.5:
                    db.add(models.ClinicalNote(patient_id=p.id, doctor_id=doc.id, appointment_id=appt.id,
                                               note=f"{reason} done. Patient tolerated procedure well.",
                                               created_at=clinic_to_utc(start + timedelta(minutes=mins))))
        db.commit()

        # Today and the next two weeks.
        today_times = [(10, 0), (10, 30), (11, 15), (12, 0), (16, 30), (17, 15), (18, 0), (18, 45), (19, 30)]
        for i, (h, m) in enumerate(today_times):
            p, doc = patients[i + 1], doctors[i % len(doctors)]
            reason, mins, _ = rng.choice(TREATMENTS)
            start = slot(today, h, m)
            end = start + timedelta(minutes=min(mins, 45))
            if end <= now:
                status = models.AppointmentStatus.COMPLETED
            elif start <= now:
                status = models.AppointmentStatus.IN_PROGRESS
            elif i % 3 == 0:
                status = models.AppointmentStatus.CONFIRMED
            else:
                status = models.AppointmentStatus.SCHEDULED
            db.add(models.Appointment(patient_id=p.id, doctor_id=doc.id, start_time=start, end_time=end, reason=reason, status=status))
        for ahead in range(1, 15):
            day = today + timedelta(days=ahead)
            if day.weekday() == 6:
                continue
            for _ in range(rng.randint(3, 7)):
                p, doc = rng.choice(active), rng.choice(doctors)
                reason, mins, _ = rng.choice(TREATMENTS)
                start = slot(day, rng.choice([10, 11, 12, 16, 17, 18, 19]), rng.choice([0, 30]))
                end = start + timedelta(minutes=mins)
                clash = db.query(models.Appointment).filter(
                    models.Appointment.doctor_id == doc.id, models.Appointment.start_time < end,
                    models.Appointment.end_time > start).first()
                if clash:
                    continue
                db.add(models.Appointment(patient_id=p.id, doctor_id=doc.id, start_time=start, end_time=end, reason=reason,
                                          status=rng.choice([models.AppointmentStatus.SCHEDULED, models.AppointmentStatus.CONFIRMED])))
        db.commit()

        add_dormant_history(db, dormant, doctors, today)

        # Treatment plans, lab work, waitlist, stock.
        for p in rng.sample(patients, 6):
            plan = models.TreatmentPlan(patient_id=p.id, title=rng.choice(["Implant + crown, lower left", "Full mouth rehabilitation",
                                        "RCT + crown, 36", "Replace old amalgam fillings"]), status=models.TreatmentPlanStatus.PROPOSED,
                                        created_by=doctors[1].id)
            for desc, tooth, cost in [("Root canal treatment", 36, 6500), ("Zirconia crown", 36, 9000), ("Scaling", None, 1500)]:
                plan.items.append(models.TreatmentPlanItem(description=desc, tooth_number=tooth, cost=cost,
                                                           status=rng.choice([models.TreatmentPlanItemStatus.PROPOSED, models.TreatmentPlanItemStatus.ACCEPTED])))
            db.add(plan)
        labs = ["Precision Dental Lab", "Smile Craft Lab", "Chennai Ceramics"]
        for i, p in enumerate(rng.sample(patients, 7)):
            status = [models.LabCaseStatus.READY, models.LabCaseStatus.IN_PROGRESS, models.LabCaseStatus.SUBMITTED,
                      models.LabCaseStatus.QUALITY_CHECK, models.LabCaseStatus.DELIVERED, models.LabCaseStatus.IN_PROGRESS,
                      models.LabCaseStatus.SUBMITTED][i]
            db.add(models.LabCase(patient_id=p.id, doctor_id=rng.choice(doctors).id, case_type=rng.choice(list(models.LabCaseType)),
                                  status=status, external_lab_name=rng.choice(labs), tooth_numbers=str(rng.choice([16, 26, 36, 46, 11])),
                                  notes=LAB_NOTE, expected_delivery=today + timedelta(days=rng.choice([-3, -1, 2, 4, 6])),
                                  delivered_at=clinic_to_utc(now) if status == models.LabCaseStatus.DELIVERED else None))
        for p in rng.sample(patients, 3):
            db.add(models.WaitlistEntry(patient_id=p.id, doctor_id=rng.choice(doctors).id, reason="Wants an earlier slot",
                                        preferred_date=today + timedelta(days=1)))
        add_vendors_and_stock(db)
        db.commit()
        print(f"Demo clinic ready: {len(patients)} patients, {len(doctors)} doctors. Staff password: {DEMO_PASSWORD}")
    finally:
        db.close()


VENDORS = [("Dental Mart Chennai", "Suresh", "9840011122"), ("Prime Dental Supplies", "Anand", "9884433221"),
           ("Surgident Distributors", "Latha", "9444055667")]


def add_dormant_history(db, dormant, doctors, today):
    """Patients last seen 7-18 months ago — they populate Recalls."""
    for p in dormant:
        start = datetime.combine(today - timedelta(days=rng.randint(210, 540)), time(11, 0))
        db.add(models.Appointment(patient_id=p.id, doctor_id=rng.choice(doctors).id, start_time=start,
                                  end_time=start + timedelta(minutes=30), reason="Scaling & polishing",
                                  status=models.AppointmentStatus.COMPLETED))
    db.commit()


def add_vendors_and_stock(db):
    vendors = []
    for name, person, phone in VENDORS:
        v = db.query(models.Vendor).filter(models.Vendor.name == name).first()
        if not v:
            v = models.Vendor(name=name, contact_person=person, phone=phone)
            db.add(v)
            db.flush()
        vendors.append(v)
    for i, (name, cat, unit, qty, reorder, cost) in enumerate(STOCK):
        item = db.query(models.InventoryItem).filter(models.InventoryItem.name == name).first()
        if item:
            item.vendor_id = item.vendor_id or vendors[i % len(vendors)].id
        else:
            db.add(models.InventoryItem(name=name, category=cat, unit=unit, quantity_on_hand=qty, reorder_threshold=reorder,
                                        unit_cost=cost, vendor_id=vendors[i % len(vendors)].id))
    db.commit()


def top_up():
    """Adds vendors and a few long-unseen patients to an already-seeded demo database."""
    db = SessionLocal()
    try:
        doctors = db.query(models.User).filter(models.User.email.like("%@demo.dentalos.in"), models.User.role == models.UserRole.DOCTOR).all()
        add_vendors_and_stock(db)
        dormant = []
        for i in range(12):
            first = rng.choice(FIRST)
            p = models.Patient(full_name=f"{first} {rng.choice(LAST)}", phone=f"9{rng.randint(100000000, 999999999)}",
                               gender=gender_for(first), address=f"{rng.choice(AREAS)}, Chennai",
                               date_of_birth=date(rng.randint(1960, 2005), rng.randint(1, 12), rng.randint(1, 28)))
            db.add(p)
            dormant.append(p)
        db.commit()
        add_dormant_history(db, dormant, doctors, clinic_now().date())
        print("Topped up: vendors linked to stock, 12 patients due for recall.")
    finally:
        db.close()


def _bill(db, patient, appt, reason, price, when_utc, paid_share):
    inv = models.Invoice(invoice_number=_generate_invoice_number(db), patient_id=patient.id, appointment_id=appt.id,
                         branch_id=patient.branch_id, status=models.InvoiceStatus.UNPAID, created_at=when_utc)
    inv.items.append(models.InvoiceItem(description=reason, quantity=1, unit_price=price, tax_percent=0))
    db.add(inv)
    db.flush()
    _recalc_invoice(inv)
    if paid_share > 0:
        db.add(models.Payment(invoice_id=inv.id, amount=round(inv.total * paid_share, 2),
                              method=rng.choice(["upi", "upi", "cash", "card"]), paid_at=when_utc))
        db.flush()
        db.refresh(inv)
        _recalc_invoice(inv)


NEAR_ALAPAKKAM = {"Alapakkam", "Valasaravakkam", "Porur", "Virugambakkam", "K.K. Nagar", "Vadapalani", "Ashok Nagar"}


# ---------------------------------------------------------------------------
# --today: a clinic day in full swing, whenever the demo is opened
# ---------------------------------------------------------------------------

OPEN, CLOSE = 8 * 60, 21 * 60  # the calendar's own hours, in minutes after midnight
OWN = "demo-"                  # ids of the rows a refresh makes, so it only ever clears its own


def made_up_patients(db, doctors) -> list:
    """The seed's own patients. People trying the demo add patients of their own, often
    real ones. Those come after the demo doctors' accounts, and a refresh must never
    give them made-up visits, bills or allergies."""
    seeded_at = min(d.created_at for d in doctors)
    return db.query(models.Patient).filter(models.Patient.created_at <= seeded_at).order_by(models.Patient.id).all()


def day_layout(minute: int, index: int) -> list:
    """One doctor's day as (start, length, what), in minutes after midnight, around `minute`.

    Always inside the calendar's hours and never overlapping. Before the clinic has been
    open long there's little room for finished visits, so each doctor starts with a
    different one and the clinic as a whole still shows every state. The third doctor's
    chair is free, which is when the board offers to call in the next patient."""
    at = min(max(minute - minute % 5, OPEN + 35), CLOSE - 105)
    if index % 3 == 1:
        at = min(at + 5, CLOSE - 105)
    rows = [(at + 10, 20, "wait_long"), (at + 30, 30, "wait_new")]
    free_from = at
    if index % 3 != 2:
        free_from = at - 20
        rows.append((free_from, 30, "chair"))

    past = [["paid", "part", "no_show", "unbilled", "paid"],
            ["part", "unbilled", "paid", "no_show", "paid"],
            ["unbilled", "no_show", "paid", "part", "paid"]][index % 3]
    room = free_from - OPEN
    n = min(len(past), room // 15)
    step = min(45, room // n // 5 * 5)
    rows += [(free_from - step * (k + 1), min(30, step), what) for k, what in enumerate(past[:n])]  # latest first

    later = ["confirmed", "booked", "cancelled", "confirmed", "booked", "booked"]
    first = at + 60
    n = min(len(later), (CLOSE - first) // 15)
    step = min(120, (CLOSE - first) // n // 15 * 15)
    rows += [(-(-(first + step * k) // 15) * 15, min(30, step), what) for k, what in enumerate(later[:n])]
    return sorted(rows)


def _clear_own(db, patients, seeded_at: datetime, since: datetime, tomorrow: datetime) -> None:
    """Removes what the seed or an earlier refresh made from `since` on. A visit someone has worked on
    (notes, a payment, a form they filled in) stays; if it was still open today it's closed."""
    A, S = models.Appointment, models.AppointmentStatus
    from_seed = and_(A.created_at <= seeded_at + timedelta(minutes=5), A.patient_id.in_([p.id for p in patients]))
    own = {a.id: a for a in db.query(A).filter(or_(A.id.like(f"{OWN}%"), from_seed), A.start_time >= since,
                                               A.start_time < tomorrow + timedelta(days=1))}
    if not own:
        return

    def linked(model):
        return db.query(model).filter(model.appointment_id.in_(list(own))).all()

    visits, forms, bills = linked(models.Visit), linked(models.IntakeForm), linked(models.Invoice)
    worked_on = {n.appointment_id for n in linked(models.ClinicalNote)}
    worked_on |= {v.appointment_id for v in visits if v.signed_at or v.findings or v.treatment or v.advice or v.rx or v.ink}
    worked_on |= {f.appointment_id for f in forms if f.submitted_at and not f.id.startswith(OWN)}
    worked_on |= {b.appointment_id for b in bills if b.created_by or any(p.recorded_by for p in b.payments)}
    gone = [i for i in own if i not in worked_on]

    for row in [*visits, *forms, *bills]:
        if row.appointment_id not in worked_on:
            db.delete(row)
    db.query(models.CallSchedule).filter(models.CallSchedule.appointment_id.in_(gone)).delete(synchronize_session=False)
    db.query(models.VoiceCallLog).filter(models.VoiceCallLog.appointment_id.in_(gone)).update(
        {"appointment_id": None}, synchronize_session=False)
    db.flush()
    for i, a in own.items():
        if i not in worked_on:
            db.delete(a)
        elif a.start_time < tomorrow and a.status in (S.SCHEDULED, S.CONFIRMED, S.CHECKED_IN, S.IN_PROGRESS):
            a.status = S.COMPLETED
    db.flush()


def _redate_lab(db, patients, today: date) -> None:
    """Keeps the seed's own lab cases in step with the calendar, with one at every stage."""
    L = models.LabCaseStatus
    stages = [(L.SUBMITTED, 6), (L.IN_PROGRESS, 4), (L.IN_PROGRESS, -2), (L.QUALITY_CHECK, 2),
              (L.READY, 1), (L.DELIVERED, -1), (L.SUBMITTED, 8)]
    cases = db.query(models.LabCase).filter(models.LabCase.notes == LAB_NOTE,
                                            models.LabCase.patient_id.in_([p.id for p in patients])).order_by(models.LabCase.id)
    for case, (status, due) in zip(cases, stages):
        case.status = status
        case.expected_delivery = today + timedelta(days=due)
        case.submitted_at = datetime.combine(case.expected_delivery - timedelta(days=9), time(6, 0))
        case.delivered_at = datetime.combine(case.expected_delivery, time(6, 0)) if status == L.DELIVERED else None


def refresh_today():
    """Makes the demo look like a working day *right now*, whenever it is shown: every
    state on screen, lab work in step with the calendar, phone bookings for tomorrow.

    Uses only the seed's made-up patients and clears only what a refresh made itself, so
    whatever people have added to the demo stays exactly as it is."""
    from app import plan
    db = SessionLocal()
    try:
        plan.ensure_tables(db)  # visits / intake_forms may not exist yet on an older database
        A, S = models.Appointment, models.AppointmentStatus
        now = clinic_now()
        midnight = datetime.combine(now.date(), time(0, 0))
        tomorrow = midnight + timedelta(days=1)
        doctors = db.query(models.User).filter(models.User.email.like("%@demo.dentalos.in"),
                                               models.User.role == models.UserRole.DOCTOR).order_by(models.User.name).all()
        if not doctors:
            raise SystemExit("No demo doctors found. Run python -m app.demo_seed first.")
        patients = made_up_patients(db, doctors)

        # Genders that match the names, and the clinic's two locations by where patients live.
        for p in patients:
            first = (p.full_name or "").split(" ")[0]
            if first in FIRST:
                p.gender = gender_for(first)
        branches = {b.name: b for b in db.query(models.Branch).all()}
        for name, addr, hq in [("Porur", "Porur Main Road, Chennai 600116", True), ("Anna Nagar", "2nd Avenue, Anna Nagar, Chennai 600040", False)]:
            if name not in branches:
                b = models.Branch(name=name, address=addr, phone="+91 90000 00000", is_headquarters=hq, is_active=True)
                db.add(b)
                branches[name] = b
        db.flush()
        by_id = {p.id: p for p in patients}
        for p in patients:
            if not p.branch_id:
                area = (p.address or "").split(",")[0].strip()
                p.branch_id = branches["Porur" if area in NEAR_ALAPAKKAM else "Anna Nagar"].id
        for inv in db.query(models.Invoice).filter(models.Invoice.branch_id.is_(None), models.Invoice.patient_id.in_(list(by_id))):
            inv.branch_id = by_id[inv.patient_id].branch_id  # so branch collections add up
        for i, d in enumerate(doctors):
            if not d.branch_id:
                d.branch_id = branches["Porur" if i % 2 == 0 else "Anna Nagar"].id

        _clear_own(db, patients, min(d.created_at for d in doctors), midnight, tomorrow)
        _redate_lab(db, patients, now.date())

        # Whatever people booked themselves keeps its slot.
        taken = {}
        for a in db.query(A).filter(A.start_time >= midnight, A.start_time < tomorrow + timedelta(days=1),
                                    A.status.notin_([S.CANCELLED, S.NO_SHOW])):
            taken.setdefault(a.doctor_id, []).append((a.start_time, a.end_time))

        def is_free(doc, start, end):
            return all(end <= s or start >= e for s, e in taken.get(doc.id, []))

        # The first doctor's patient in the chair is allergic to penicillin, so the pad's
        # warning can be seen, and so is the patient whose booking form is in.
        day = random.Random(now.date().toordinal())
        day.shuffle(patients)
        patients.sort(key=lambda p: "penicillin" not in (p.allergies or "").lower())
        in_chair, form_in = patients[:2]
        for p in (in_chair, form_in):
            if "penicillin" not in (p.allergies or "").lower():
                p.allergies = "Penicillin"
        rest = patients[2:]
        day.shuffle(rest)
        pool = itertools.cycle(rest)

        status = {"paid": S.COMPLETED, "part": S.COMPLETED, "unbilled": S.COMPLETED, "no_show": S.NO_SHOW, "chair": S.IN_PROGRESS,
                  "wait_long": S.CHECKED_IN, "wait_new": S.CHECKED_IN, "confirmed": S.CONFIRMED, "booked": S.SCHEDULED, "cancelled": S.CANCELLED}
        priced = [t for t in TREATMENTS if t[2]]
        made, to_bill = Counter(), []
        for i, doc in enumerate(doctors):
            for start_min, length, what in day_layout(now.hour * 60 + now.minute, i):
                start = midnight + timedelta(minutes=start_min)
                end = start + timedelta(minutes=length)
                if not is_free(doc, start, end):
                    continue
                p = in_chair if i == 0 and what == "chair" else next(pool)
                reason, _, price = day.choice(priced)
                arrived = {"wait_long": now - timedelta(minutes=26), "wait_new": now - timedelta(minutes=6)}.get(what)
                if status[what] in (S.COMPLETED, S.IN_PROGRESS):
                    arrived = start - timedelta(minutes=10)
                a = A(id=OWN + models.gen_uuid(), patient_id=p.id, doctor_id=doc.id, start_time=start, end_time=end, reason=reason,
                      status=status[what], checked_in_at=clinic_to_utc(arrived) if arrived else None,
                      confirmed_at=clinic_to_utc(start - timedelta(days=1)) if what != "booked" else None,
                      cancellation_reason=day.choice(["Patient requested", "Patient unwell", "Rescheduling"]) if what == "cancelled" else None)
                if what == "chair":
                    a.updated_at = clinic_to_utc(now - timedelta(minutes=14))  # "in the chair" is timed from here
                db.add(a)
                made[what] += 1
                if what in ("paid", "part"):
                    to_bill.append((min(end, now), p, a, reason, price, 1.0 if what == "paid" else 0.5))
        db.flush()
        for done, p, a, reason, price, share in sorted(to_bill, key=lambda b: b[0]):
            _bill(db, p, a, reason, price, clinic_to_utc(done), share)

        # Requests: phone bookings for tomorrow. One form just sent, one sent hours ago, one filled in.
        for (h, m), doc, p, what in [((10, 30), doctors[0], None, "sent"), ((11, 30), doctors[1 % len(doctors)], form_in, "filled"),
                                     ((17, 30), doctors[2 % len(doctors)], None, "late")]:
            start = tomorrow + timedelta(hours=h, minutes=m)
            while not is_free(doc, start, start + timedelta(minutes=30)):
                start += timedelta(minutes=30)
            p = p or next(pool)
            a = A(id=OWN + models.gen_uuid(), patient_id=p.id, doctor_id=doc.id, start_time=start, end_time=start + timedelta(minutes=30),
                  status=S.SCHEDULED, reason="Check-up" if what == "late" else "Tooth pain", notes="Phone booking")
            db.add(a)
            db.flush()
            form = models.IntakeForm(token=plan.new_token(), appointment_id=a.id, patient_id=p.id,
                                     created_at=clinic_to_utc(now - {"sent": timedelta(minutes=20), "filled": timedelta(minutes=45), "late": timedelta(hours=3)}[what]))
            if what == "filled":
                form.id = OWN + models.gen_uuid()  # not something a person filled in
                p.medical_history = p.medical_history or "Diabetes"
                form.answers = {"name": p.full_name, "age": now.year - p.date_of_birth.year if p.date_of_birth else None, "gender": p.gender,
                                "area": (p.address or "Chennai").split(",")[0], "reason": "Pain in lower left tooth for 3 days",
                                "conditions": [p.medical_history], "allergies": p.allergies, "medicines": "", "pregnant": False, "consent": True}
                form.filled_by = "patient"
                form.submitted_at = clinic_to_utc(now - timedelta(minutes=12))
            db.add(form)
            made[f"request {what}"] += 1
        db.commit()
        print(f"Demo refreshed for {now:%a %d %b %Y, %I:%M %p}: {dict(made)}")
    finally:
        db.close()


if __name__ == "__main__":
    if "--top-up" in sys.argv:
        top_up()
    elif "--today" in sys.argv:
        refresh_today()
    else:
        run(force="--force" in sys.argv)

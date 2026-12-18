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
import random
import sys
from datetime import date, datetime, time, timedelta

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
                                  notes="Zirconia, shade A2", expected_delivery=today + timedelta(days=rng.choice([-3, -1, 2, 4, 6])),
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


def refresh_today():
    """Makes the demo look like a working day *right now*, whenever it is shown:
    earlier visits done and billed, one patient in the chair, one waiting, the
    rest of the day booked. Also fixes names/genders and sets up both branches.
    Only touches demo data (demo doctors' appointments, demo patients)."""
    db = SessionLocal()
    try:
        from app import plan
        plan.ensure_tables(db)  # visits / intake_forms may not exist yet on an older database
        now = clinic_now()
        today = now.date()
        doctors = db.query(models.User).filter(models.User.email.like("%@demo.dentalos.in"),
                                               models.User.role == models.UserRole.DOCTOR).order_by(models.User.name).all()
        if not doctors:
            raise SystemExit("No demo doctors found. Run python -m app.demo_seed first.")

        # Genders that match the names.
        for p in db.query(models.Patient).all():
            first = (p.full_name or "").split(" ")[0]
            if first in FIRST:
                p.gender = gender_for(first)

        # The clinic's two locations, with patients assigned by where they live.
        branches = {b.name: b for b in db.query(models.Branch).all()}
        for name, addr, hq in [("Porur", "Porur Main Road, Chennai 600116", True), ("Anna Nagar", "2nd Avenue, Anna Nagar, Chennai 600040", False)]:
            if name not in branches:
                b = models.Branch(name=name, address=addr, phone="+91 90000 00000", is_headquarters=hq, is_active=True)
                db.add(b)
                branches[name] = b
        db.flush()
        for p in db.query(models.Patient).filter(models.Patient.branch_id.is_(None)).all():
            area = (p.address or "").split(",")[0].strip()
            p.branch_id = branches["Porur" if area in NEAR_ALAPAKKAM else "Anna Nagar"].id
        db.flush()
        # Earlier invoices take their patient's branch, so branch collections add up.
        for inv in db.query(models.Invoice).filter(models.Invoice.branch_id.is_(None)).all():
            inv.branch_id = db.query(models.Patient.branch_id).filter(models.Patient.id == inv.patient_id).scalar()
        for i, d in enumerate(doctors):
            if not d.branch_id:
                d.branch_id = branches["Porur" if i % 2 == 0 else "Anna Nagar"].id

        # Rebuild today's demo schedule around the current time.
        start_of_day = datetime.combine(today, time(0, 0))
        doctor_ids = [d.id for d in doctors]
        old = db.query(models.Appointment).filter(models.Appointment.doctor_id.in_(doctor_ids),
                                                  models.Appointment.start_time >= start_of_day,
                                                  models.Appointment.start_time < start_of_day + timedelta(days=1)).all()
        for a in old:
            billed = db.query(models.Invoice).filter(models.Invoice.appointment_id == a.id).first()
            if billed:
                continue
            db.query(models.CallSchedule).filter(models.CallSchedule.appointment_id == a.id).delete(synchronize_session=False)
            db.query(models.ClinicalNote).filter(models.ClinicalNote.appointment_id == a.id).delete(synchronize_session=False)
            # The doctor's pad and the WhatsApp booking form hang off the appointment too.
            db.query(models.Visit).filter(models.Visit.appointment_id == a.id).delete(synchronize_session=False)
            db.query(models.IntakeForm).filter(models.IntakeForm.appointment_id == a.id).delete(synchronize_session=False)
            db.delete(a)
        db.flush()

        patients = db.query(models.Patient).filter(models.Patient.full_name.notlike("ZZTEST%")).all()
        rng.shuffle(patients)
        S = models.AppointmentStatus
        # Every state on screen at once, whatever the hour: the day is laid out
        # around *now* (rounded to 5 minutes), not around fixed clinic hours.
        # (offset in minutes from now, length, status, billing: 1 paid, 0.5 part paid, 0 unbilled)
        plan_rows = [
            (-240, 30, S.COMPLETED, 1.0), (-200, 30, S.COMPLETED, 0.5), (-160, 30, S.COMPLETED, 0),
            (-120, 30, S.NO_SHOW, None), (-90, 30, S.CANCELLED, None), (-55, 30, S.COMPLETED, 1.0),
            (-20, 45, S.IN_PROGRESS, None),
            (0, 30, S.CHECKED_IN, 25), (15, 30, S.CHECKED_IN, 8),      # waiting: one over 20 min (red), one fresh
            (45, 30, S.CONFIRMED, None), (90, 45, S.SCHEDULED, None), (135, 30, S.CONFIRMED, None), (180, 30, S.SCHEDULED, None),
        ]
        anchor = now.replace(second=0, microsecond=0) - timedelta(minutes=now.minute % 5)
        reasons = ["Cancelled by patient", "Patient unwell", "Rescheduling"]
        made = 0
        pi = 0
        for di, doc in enumerate(doctors):
            for k, (off, mins, status, extra) in enumerate(plan_rows):
                start = anchor + timedelta(minutes=off + di * 5)  # doctors a few minutes apart
                if start.date() != today:
                    continue  # just after midnight / late at night: keep only today's slots
                p = patients[pi % len(patients)]
                pi += 1
                reason, _, price = TREATMENTS[(k + di * 3) % len(TREATMENTS)]
                end = start + timedelta(minutes=mins)
                checked = None
                if status == S.CHECKED_IN:
                    checked = clinic_to_utc(now - timedelta(minutes=extra))
                elif status in (S.IN_PROGRESS, S.COMPLETED):
                    checked = clinic_to_utc(start - timedelta(minutes=10))
                appt = models.Appointment(
                    patient_id=p.id, doctor_id=doc.id, start_time=start, end_time=end, reason=reason, status=status,
                    checked_in_at=checked,
                    confirmed_at=clinic_to_utc(start - timedelta(days=1)) if status != S.SCHEDULED else None,
                    cancellation_reason=reasons[di % len(reasons)] if status == S.CANCELLED else None,
                )
                db.add(appt)
                db.flush()
                made += 1
                if status == S.COMPLETED and extra and price:
                    _bill(db, p, appt, reason, price, clinic_to_utc(end), extra)

        # Requests: phone bookings for tomorrow, one waiting for the patient's form
        # and one with the form filled in (with an allergy, so the red chip shows).
        from app import plan as _plan
        for a in db.query(models.Appointment).filter(models.Appointment.notes == "Phone booking (demo)").all():
            db.query(models.IntakeForm).filter(models.IntakeForm.appointment_id == a.id).delete(synchronize_session=False)
            db.query(models.Visit).filter(models.Visit.appointment_id == a.id).delete(synchronize_session=False)
            db.delete(a)
        db.flush()
        tomorrow = today + timedelta(days=1)
        for j, (h, m, filled) in enumerate([(10, 30, False), (11, 30, True), (17, 30, False)]):
            p = patients[(pi + j) % len(patients)]
            start = datetime.combine(tomorrow, time(h, m))
            appt = models.Appointment(patient_id=p.id, doctor_id=doctors[j % len(doctors)].id, start_time=start,
                                      end_time=start + timedelta(minutes=30), status=S.SCHEDULED,
                                      reason="Tooth pain" if j != 2 else "Check-up", notes="Phone booking (demo)")
            db.add(appt)
            db.flush()
            form = models.IntakeForm(token=_plan.new_token(), appointment_id=appt.id, patient_id=p.id,
                                     created_at=datetime.utcnow() - timedelta(hours=3 if j == 2 else 1))
            if filled:
                p.allergies = p.allergies or "Penicillin"
                p.medical_history = p.medical_history or "Diabetes"
                form.answers = {"name": p.full_name, "age": 41, "gender": p.gender, "area": (p.address or "Chennai").split(",")[0],
                                "reason": "Pain in lower left tooth for 3 days", "conditions": ["Diabetes"],
                                "allergies": p.allergies, "medicines": "", "pregnant": False, "consent": True}
                form.filled_by = "patient"
                form.submitted_at = datetime.utcnow() - timedelta(minutes=12)
            db.add(form)
        db.commit()
        print(f"Demo refreshed for {today:%d %b %Y}: {made} visits today around {now:%I:%M %p} (every state), 3 phone-booking requests for tomorrow.")
    finally:
        db.close()


if __name__ == "__main__":
    if "--top-up" in sys.argv:
        top_up()
    elif "--today" in sys.argv:
        refresh_today()
    else:
        run(force="--force" in sys.argv)

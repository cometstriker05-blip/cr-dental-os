"""
Fills an EMPTY database with a realistic demo clinic, for sales demos and
screenshots. Never run this against a live clinic's database.

    python -m app.demo_seed            # refuses if any patients exist
    python -m app.demo_seed --force    # adds demo data anyway (dev only)

Demo staff sign in with password Demo-2026 (e.g. anitha@demo.crdental.in).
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
    ("Dr. Anitha Rao", "anitha@demo.crdental.in", "Endodontics", "BDS, MDS (Endodontics)", "TN-18342"),
    ("Dr. Karthik Subramanian", "karthik@demo.crdental.in", "Implantology", "BDS, MDS (Prosthodontics)", "TN-20917"),
    ("Dr. Meera Iyer", "meera@demo.crdental.in", "Orthodontics", "BDS, MDS (Orthodontics)", "TN-22451"),
]
FIRST = ["Priya", "Lakshmi", "Arun", "Karthik", "Divya", "Suresh", "Meena", "Vignesh", "Anjali", "Ramesh", "Kavya",
         "Senthil", "Deepa", "Ganesh", "Revathi", "Harish", "Nandhini", "Prakash", "Swathi", "Balaji", "Janani",
         "Murali", "Sangeetha", "Ashwin", "Keerthana", "Rajesh", "Pooja", "Vinoth", "Aishwarya", "Srinivasan"]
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


def run(force: bool = False):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.query(models.Patient).count() and not force:
            raise SystemExit("This database already has patients. Demo data is only for empty databases (use --force in dev).")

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
        if not db.query(models.User).filter(models.User.email == "desk@demo.crdental.in").first():
            db.add(models.User(name="Revathi (Front desk)", email="desk@demo.crdental.in", role=models.UserRole.RECEPTIONIST,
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
                date_of_birth=dob, gender=rng.choice(["Male", "Female"]),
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
        doctors = db.query(models.User).filter(models.User.email.like("%@demo.crdental.in"), models.User.role == models.UserRole.DOCTOR).all()
        add_vendors_and_stock(db)
        dormant = []
        for i in range(12):
            p = models.Patient(full_name=f"{rng.choice(FIRST)} {rng.choice(LAST)}", phone=f"9{rng.randint(100000000, 999999999)}",
                               gender=rng.choice(["Male", "Female"]), address=f"{rng.choice(AREAS)}, Chennai",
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
                         status=models.InvoiceStatus.UNPAID, created_at=when_utc)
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


if __name__ == "__main__":
    if "--top-up" in sys.argv:
        top_up()
    else:
        run(force="--force" in sys.argv)

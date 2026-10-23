"""What the assistant can do.

Read tools run straight away and return compact facts. Change tools never run
straight away: `prepare` looks things up, checks for problems and returns a
card describing exactly what will happen plus the API requests that will do it.
Those requests run only after the person presses Confirm (see app.ai.agent).

Every tool goes through the app's own API in-process, with the signed-in
person's login, so the same validation, role checks and audit log apply as
when they click through the screens themselves.
"""
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Awaitable, Callable, Optional

import httpx

ADMIN, DOCTOR, DESK = "admin", "doctor", "receptionist"
STAFF = {ADMIN, DOCTOR, DESK}
CLINICAL = {ADMIN, DOCTOR}
BILLING = {ADMIN, DESK}
REPORTS = {ADMIN, DOCTOR}

ACTIVE_STATUSES = {"scheduled", "confirmed", "checked_in", "in_progress"}

# Mirrors RX_TEMPLATES in the patient chart: a drug that clashes with a recorded allergy.
ALLERGY_CLASHES = [
    (re.compile(r"penicillin|amoxi", re.I), re.compile(r"amoxi|augmentin|clavulan|ampicillin|penicillin", re.I)),
    (re.compile(r"nsaid|ibuprofen|aspirin", re.I), re.compile(r"ibuprofen|aspirin|diclofenac|aceclofenac|ketorolac|naproxen", re.I)),
    (re.compile(r"sulfa|sulpha", re.I), re.compile(r"sulfa|sulpha|cotrimoxazole|septran", re.I)),
    (re.compile(r"metronidazole|flagyl", re.I), re.compile(r"metronidazole|flagyl", re.I)),
    (re.compile(r"azithro|macrolide", re.I), re.compile(r"azithro|clarithro|erythro", re.I)),
]


class ToolError(Exception):
    """Told back to the model so it can correct itself or ask the person."""


# ---------- formatting ----------

def rupees(value) -> str:
    n = int(round(float(value or 0)))
    s = str(abs(n))
    if len(s) > 3:
        head, tail, groups = s[:-3], s[-3:], []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups) + "," + tail
    return ("-" if n < 0 else "") + "₹" + s


def clock(dt: datetime) -> str:
    h = dt.hour % 12 or 12
    return f"{h}:{dt.minute:02d} {'am' if dt.hour < 12 else 'pm'}"


def day_label(d: date) -> str:
    return f"{d:%a} {d.day} {d:%b} {d.year}" if d.year != date.today().year else f"{d:%a} {d.day} {d:%b}"


def when(dt: datetime) -> str:
    return f"{day_label(dt.date())}, {clock(dt)}"


def parse_dt(value) -> Optional[datetime]:
    if not value:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=None)


def parse_day(value: str, field_name="date") -> date:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        raise ToolError(f"{field_name} must be YYYY-MM-DD, got {value!r}")


def parse_clock(value: str) -> tuple[int, int]:
    text = str(value).strip().lower().replace(".", ":")
    m = re.fullmatch(r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", text)
    if not m:
        raise ToolError(f"Time must look like 17:30, got {value!r}")
    h, mnt, half = int(m.group(1)), int(m.group(2) or 0), m.group(3)
    if half == "pm" and h < 12:
        h += 12
    if half == "am" and h == 12:
        h = 0
    if not (0 <= h < 24 and 0 <= mnt < 60):
        raise ToolError(f"{value!r} isn't a valid time")
    return h, mnt


def age_from(dob) -> Optional[int]:
    if not dob:
        return None
    d = date.fromisoformat(str(dob)[:10])
    today = date.today()
    return today.year - d.year - ((today.month, today.day) < (d.month, d.day))


def short(text, limit=240):
    text = (text or "").strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


# ---------- context ----------

@dataclass
class Prepared:
    title: str
    lines: list                      # [[label, value], ...]
    requests: list                   # [{"method", "path", "json"?, "params"?}]
    warnings: list = field(default_factory=list)
    summary: str = ""                # one line for the model


class Ctx:
    """In-process access to the app's API as the signed-in person."""

    def __init__(self, app, authorization: str, user, now: datetime, db=None):
        self.user = user
        self.db = db
        self.role = user.role.value if hasattr(user.role, "value") else str(user.role)
        self.now = now
        self._http = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://dos.internal",
            headers={"Authorization": authorization, "X-DOS-Source": "assistant"}, timeout=60)
        self._doctors = None
        self._clinic = None

    async def close(self):
        await self._http.aclose()

    async def request(self, method, path, params=None, json=None):
        resp = await self._http.request(method, path, params=params, json=json)
        try:
            data = resp.json()
        except ValueError:
            data = {"detail": resp.text[:300]}
        return resp.status_code, data

    async def get(self, path, **params):
        status, data = await self.request("GET", path, params={k: v for k, v in params.items() if v is not None})
        if status >= 400:
            raise ToolError(_detail(data, status))
        return data

    async def doctors(self) -> list:
        if self._doctors is None:
            self._doctors = [{"id": d["id"], "name": d["name"], "specialization": d.get("specialization")}
                             for d in await self.get("/api/staff/doctors")]
        return self._doctors

    async def clinic(self) -> dict:
        if self._clinic is None:
            self._clinic = await self.get("/api/clinic")
        return self._clinic

    async def doctor(self, value) -> dict:
        docs = await self.doctors()
        for d in docs:
            if d["id"] == value:
                return d
        wanted = re.sub(r"^dr\.?\s*", "", str(value or "").strip(), flags=re.I).lower()
        matches = [d for d in docs if wanted and wanted in d["name"].lower()]
        if len(matches) == 1:
            return matches[0]
        names = ", ".join(f"{d['name']} ({d['id']})" for d in docs)
        raise ToolError(f"Doctor {value!r} not found or ambiguous. Doctors: {names}")

    def pending(self, ref: str):
        """A record a not-yet-confirmed card will create. Returns ("done", real_id)
        once that card has run, or ("pending", request_body) while it waits."""
        from app import models
        action_id = str(ref).split("pending:", 1)[-1]
        action = None
        if self.db is not None:
            action = self.db.query(models.AiAction).filter(models.AiAction.id == action_id,
                                                           models.AiAction.user_id == self.user.id).first()
        if not action:
            raise ToolError(f"{ref} isn't a card from this conversation.")
        if action.status == models.AiActionStatus.DONE and (action.result or {}).get("created_id"):
            return "done", action.result["created_id"]
        if action.status != models.AiActionStatus.PENDING:
            raise ToolError(f"The card “{action.preview.get('title')}” was {action.status.value}; it can't be used.")
        body = next((r.get("json") for r in action.requests if r["method"] == "POST" and r.get("json")), None) or {}
        return "pending", body

    async def patient(self, value) -> dict:
        if str(value).startswith("pending:"):
            state, data = self.pending(value)
            if state == "done":
                value = data
            else:
                return {"id": value, "full_name": data.get("full_name", "New patient"), "phone": data.get("phone", ""),
                        "email": data.get("email"), "allergies": data.get("allergies"), "pending": True}
        status, data = await self.request("GET", f"/api/patients/{value}")
        if status == 200:
            return data
        rows = await self.get("/api/patients", search=str(value), limit=5)
        if len(rows) == 1:
            return rows[0]
        if not rows:
            raise ToolError(f"No patient matches {value!r}. Use find_patients, or register them first.")
        raise ToolError("Several patients match: " + "; ".join(
            f"{r['full_name']} {r['phone']} (id {r['id']})" for r in rows) + ". Ask which one.")


async def _appointment(ctx: "Ctx", value) -> dict:
    if str(value).startswith("pending:"):
        state, data = ctx.pending(value)
        if state == "done":
            value = data
        else:
            p = await ctx.patient(data.get("patient_id"))
            d = await ctx.doctor(data.get("doctor_id"))
            return {**data, "id": value, "status": "scheduled", "patient_name": p["full_name"], "doctor_name": d["name"]}
    return await ctx.get(f"/api/appointments/{value}")


async def _invoice(ctx: "Ctx", value) -> dict:
    if str(value).startswith("pending:"):
        state, data = ctx.pending(value)
        if state == "done":
            value = data
        else:
            p = await ctx.patient(data.get("patient_id"))
            total = sum(i["unit_price"] * i.get("quantity", 1) * (1 + i.get("tax_percent", 0) / 100)
                        for i in data.get("items", [])) - float(data.get("discount") or 0)
            return {"id": value, "invoice_number": "(new invoice)", "patient_name": p["full_name"], "total": total,
                    "amount_paid": float((data.get("payment") or {}).get("amount") or 0)}
    return await ctx.get(f"/api/billing/invoices/{value}")


def _detail(data, status) -> str:
    detail = data.get("detail") if isinstance(data, dict) else None
    if isinstance(detail, list):  # validation errors
        detail = "; ".join(f"{'.'.join(str(x) for x in e.get('loc', [])[1:])}: {e.get('msg')}" for e in detail)
    if status == 403:
        return detail or "Your role isn't allowed to do this."
    return str(detail or f"Request failed ({status})")


def _appt_row(a: dict) -> dict:
    start, end = parse_dt(a["start_time"]), parse_dt(a["end_time"])
    return {"id": a["id"], "start": start.strftime("%Y-%m-%d %H:%M"), "end": end.strftime("%H:%M"),
            "patient": a.get("patient_name"), "patient_id": a["patient_id"], "doctor": a.get("doctor_name"),
            "doctor_id": a["doctor_id"], "reason": a.get("reason"), "status": a["status"],
            "billed": a.get("invoice_status")}


def _invoice_row(i: dict) -> dict:
    return {"id": i["id"], "number": i["invoice_number"], "patient": i.get("patient_name"),
            "patient_id": i["patient_id"], "status": i["status"], "total": i["total"],
            "paid": i["amount_paid"], "balance": round(i["total"] - i["amount_paid"], 2),
            "date": str(i["created_at"])[:10]}


# ---------- read tools ----------

async def find_patients(ctx: Ctx, args):
    rows = await ctx.get("/api/patients", search=args["query"], limit=8)
    return {"patients": [{
        "id": r["id"], "name": r["full_name"], "phone": r["phone"], "age": age_from(r.get("date_of_birth")),
        "gender": r.get("gender"), "allergies": r.get("allergies"), "email": r.get("email"),
        "last_visit": str(r.get("last_visit") or "")[:16] or None,
        "next_visit": str(r.get("next_visit") or "")[:16] or None, "balance_due": r.get("balance_due", 0),
    } for r in rows], "note": "Only the first 8 matches are shown." if len(rows) == 8 else None}


async def patient_overview(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    pid = p["id"]
    if p.get("pending"):
        return {"id": pid, "name": p["full_name"], "phone": p["phone"],
                "note": "Not registered yet: their registration card is waiting for confirmation. No history."}
    appts = [_appt_row(a) for a in await ctx.get("/api/appointments", patient_id=pid)]
    now = ctx.now.strftime("%Y-%m-%d %H:%M")
    invoices = [_invoice_row(i) for i in await ctx.get("/api/billing/invoices", patient_id=pid, limit=50)]
    out = {
        "id": pid, "name": p["full_name"], "phone": p["phone"], "email": p.get("email"),
        "age": age_from(p.get("date_of_birth")), "gender": p.get("gender"),
        "allergies": p.get("allergies"), "medical_history": short(p.get("medical_history")),
        "current_medications": short(p.get("current_medications")), "chief_complaint": p.get("chief_complaint"),
        "upcoming_visits": [a for a in appts if a["start"] >= now and a["status"] in ACTIVE_STATUSES][:5],
        "recent_visits": [a for a in appts if a["start"] < now][-5:],
        "balance_due": round(sum(i["balance"] for i in invoices), 2),
        "unpaid_invoices": [i for i in invoices if i["balance"] > 0][:10],
    }
    if ctx.role in CLINICAL:
        notes = await ctx.get(f"/api/clinical-notes/patient/{pid}")
        out["recent_notes"] = [{"date": str(n.get("created_at"))[:10], "note": short(n.get("note"), 300),
                                "prescription": short(n.get("prescription"), 200)} for n in notes[:3]]
        chart = await ctx.get(f"/api/dental-chart/patient/{pid}")
        out["tooth_findings"] = [{"tooth": c["tooth_number"], "condition": c["condition"],
                                  "surface": c.get("surface"), "notes": short(c.get("notes"), 120)} for c in chart[:20]]
        plans = await ctx.get("/api/treatment-plans", patient_id=pid)
        out["treatment_plans"] = [{"id": t["id"], "title": t["title"], "status": t.get("status"),
                                   "items": [{"description": i["description"], "tooth": i.get("tooth_number"),
                                              "cost": i.get("cost"), "status": i.get("status")} for i in t.get("items", [])]}
                                  for t in plans[:5]]
    return out


async def day_schedule(ctx: Ctx, args):
    d = parse_day(args.get("date") or ctx.now.date().isoformat())
    doctor_id = (await ctx.doctor(args["doctor_id"]))["id"] if args.get("doctor_id") else None
    rows = await ctx.get("/api/appointments", date_from=f"{d}T00:00:00", date_to=f"{d + timedelta(days=1)}T00:00:00",
                         doctor_id=doctor_id)
    appts = [_appt_row(a) for a in rows]
    return {"date": d.isoformat(), "weekday": f"{d:%A}", "appointments": appts,
            "counts": {s: sum(1 for a in appts if a["status"] == s) for s in {a["status"] for a in appts}}}


async def find_free_slots(ctx: Ctx, args):
    d = parse_day(args["date"])
    doctor = await ctx.doctor(args["doctor_id"])
    duration = int(args.get("duration_minutes") or 30)
    eh, em = parse_clock(args.get("earliest") or "09:00")
    lh, lm = parse_clock(args.get("latest") or "20:00")
    rows = await ctx.get("/api/appointments", date_from=f"{d}T00:00:00", date_to=f"{d + timedelta(days=1)}T00:00:00",
                         doctor_id=doctor["id"])
    busy = [(parse_dt(a["start_time"]), parse_dt(a["end_time"])) for a in rows if a["status"] in ACTIVE_STATUSES | {"completed"}]
    t = datetime.combine(d, datetime.min.time()).replace(hour=eh, minute=em)
    stop = datetime.combine(d, datetime.min.time()).replace(hour=lh, minute=lm)
    floor = ctx.now + timedelta(minutes=10)
    slots = []
    while t + timedelta(minutes=duration) <= stop and len(slots) < 16:
        end = t + timedelta(minutes=duration)
        if t >= floor and not any(s < end and t < e for s, e in busy):
            slots.append(t.strftime("%H:%M"))
        t += timedelta(minutes=15)
    return {"doctor": doctor["name"], "date": d.isoformat(), "weekday": f"{d:%A}", "duration_minutes": duration,
            "free_start_times": slots, "booked": [f"{s:%H:%M}-{e:%H:%M}" for s, e in busy]}


async def clinic_today(ctx: Ctx, args):
    s = await ctx.get("/api/dashboard/summary")
    att = s.get("attention") or {}
    return {
        "date": ctx.now.date().isoformat(), "appointments_today": s["todays_appointments"],
        "checked_in_today": s["checked_in_today"], "collected_today": s["revenue_today"],
        "collected_this_month": s.get("revenue_this_month"), "outstanding_total": s["outstanding_total"],
        "unpaid_invoices": s.get("outstanding_count"), "patients_total": s["patients_total"],
        "new_patients_this_month": s.get("new_patients_this_month"),
        "status_breakdown": s.get("appointment_status_breakdown"),
        "attention": {
            "lab_ready": [i.get("label") or i for i in att.get("lab_ready", [])][:8],
            "lab_overdue": [i.get("label") or i for i in att.get("lab_overdue", [])][:8],
            "low_stock": [i.get("label") or i for i in att.get("low_stock", [])][:8],
            "birthdays": [i.get("label") or i for i in att.get("birthdays", [])][:8],
            "waitlist_waiting": att.get("waitlist_waiting"), "recall_due": att.get("recall_due"),
        },
    }


async def invoices(ctx: Ctx, args):
    rows = await ctx.get("/api/billing/invoices", status_filter=args.get("status"),
                         outstanding=bool(args.get("outstanding_only")) or None, search=args.get("search"),
                         patient_id=args.get("patient_id"), date_from=args.get("date_from"),
                         date_to=args.get("date_to"), limit=min(int(args.get("limit") or 25), 100))
    out = [_invoice_row(i) for i in rows]
    min_balance = args.get("min_balance")
    if min_balance:
        out = [i for i in out if i["balance"] >= float(min_balance)]
    return {"invoices": out, "count": len(out), "total_billed": round(sum(i["total"] for i in out), 2),
            "total_balance": round(sum(i["balance"] for i in out), 2)}


async def business_report(ctx: Ctx, args):
    r = await ctx.get("/api/reports/summary", date_from=args.get("date_from"), date_to=args.get("date_to"))
    for key, value in list(r.items()):
        if isinstance(value, list) and len(value) > 12:
            r[key] = value[:12]
    return r


async def lab_cases(ctx: Ctx, args):
    rows = await ctx.get("/api/lab-cases", status_filter=args.get("status"), patient_id=args.get("patient_id"))
    today = ctx.now.date().isoformat()
    out = [{"id": c["id"], "patient": c.get("patient_name"), "patient_id": c["patient_id"], "doctor": c.get("doctor_name"),
            "type": c["case_type"], "status": c["status"], "lab": c.get("external_lab_name"),
            "teeth": c.get("tooth_numbers"), "due": c.get("expected_delivery"),
            "overdue": bool(c.get("expected_delivery") and c["expected_delivery"] < today
                            and c["status"] not in ("delivered", "cancelled", "ready"))} for c in rows]
    return {"cases": out[:40], "count": len(out)}


async def inventory(ctx: Ctx, args):
    rows = await ctx.get("/api/inventory/items", low_stock_only=bool(args.get("low_stock_only")) or None)
    q = (args.get("search") or "").lower()
    out = [{"id": i["id"], "name": i["name"], "category": i.get("category"), "on_hand": i["quantity_on_hand"],
            "unit": i["unit"], "reorder_at": i["reorder_threshold"], "unit_cost": i["unit_cost"],
            "low": i["quantity_on_hand"] <= i["reorder_threshold"]} for i in rows if q in i["name"].lower()]
    return {"items": out[:40], "count": len(out)}


async def recall_due(ctx: Ctx, args):
    rows = await ctx.get("/api/reminders/recall-due", months=int(args.get("months") or 6))
    return {"count": len(rows), "patients": [{"id": r["patient_id"], "name": r["full_name"], "phone": r.get("phone"),
                                              "email": r.get("email"), "last_visit": str(r.get("last_visit") or "")[:10]}
                                             for r in rows[:60]]}


async def waitlist(ctx: Ctx, args):
    rows = await ctx.get("/api/waitlist")
    return {"entries": [{"id": w["id"], "patient": w.get("patient_name"), "patient_id": w["patient_id"],
                         "phone": w.get("patient_phone"), "doctor": w.get("doctor_name"),
                         "preferred_date": w.get("preferred_date"), "reason": w.get("reason"), "status": w["status"]}
                        for w in rows[:40]]}


async def fee_list(ctx: Ctx, args):
    c = await ctx.clinic()
    return {"fees": c.get("fee_schedule") or [], "working_hours": c.get("working_hours"),
            "clinic_phone": c.get("phone"), "gstin": c.get("gstin")}


# ---------- change tools (prepare only; they run on Confirm) ----------

def _fee(fees: list, description: str) -> Optional[float]:
    wanted = description.strip().lower()
    for f in fees:
        if f["name"].strip().lower() == wanted:
            return float(f["price"])
    close = [f for f in fees if f["name"].strip().lower() in wanted or wanted in f["name"].strip().lower()]
    return float(close[0]["price"]) if len(close) == 1 else None


async def prep_register_patient(ctx: Ctx, args):
    name = (args.get("full_name") or "").strip()
    phone = re.sub(r"[^\d+]", "", args.get("phone") or "")
    if not name or len(re.sub(r"\D", "", phone)) < 10:
        raise ToolError("A full name and a 10-digit mobile number are needed to register a patient.")
    body = {"full_name": name, "phone": phone}
    for key in ("gender", "email", "allergies", "medical_history", "chief_complaint", "address", "current_medications"):
        if args.get(key):
            body[key] = args[key]
    lines, warnings = [["Name", name], ["Mobile", phone]], []
    if args.get("date_of_birth"):
        body["date_of_birth"] = parse_day(args["date_of_birth"], "date_of_birth").isoformat()
        lines.append(["Date of birth", body["date_of_birth"]])
    elif args.get("age_years"):
        age = int(args["age_years"])
        today = ctx.now.date()
        body["date_of_birth"] = today.replace(year=today.year - age).isoformat() if not (today.month == 2 and today.day == 29) \
            else date(today.year - age, 2, 28).isoformat()
        lines.append(["Age", f"{age} (date of birth estimated)"])
    for key, label in (("gender", "Gender"), ("email", "Email"), ("allergies", "Allergies"),
                       ("medical_history", "Medical history"), ("chief_complaint", "Reason")):
        if body.get(key):
            lines.append([label, body[key]])
    same = await ctx.get("/api/patients", search=re.sub(r"\D", "", phone)[-10:], limit=3)
    if same:
        warnings.append("Same mobile as " + ", ".join(p["full_name"] for p in same) + " (families often share numbers).")
    return Prepared("Register a new patient", lines, [{"method": "POST", "path": "/api/patients", "json": body}],
                    warnings, f"register {name}")


async def prep_book_appointment(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    doctor = await ctx.doctor(args["doctor_id"])
    d = parse_day(args["date"])
    h, m = parse_clock(args["start_time"])
    start = datetime.combine(d, datetime.min.time()).replace(hour=h, minute=m)
    duration = int(args.get("duration_minutes") or 30)
    end = start + timedelta(minutes=duration)
    warnings = []
    if start < ctx.now:
        warnings.append("This time is in the past.")
    day = await ctx.get("/api/appointments", date_from=f"{d}T00:00:00", date_to=f"{d + timedelta(days=1)}T00:00:00",
                        doctor_id=doctor["id"])
    clash = [a for a in day if a["status"] in ACTIVE_STATUSES
             and parse_dt(a["start_time"]) < end and start < parse_dt(a["end_time"])]
    if clash:
        a = clash[0]
        raise ToolError(f"{doctor['name']} already has {a.get('patient_name')} at {clock(parse_dt(a['start_time']))}. "
                        "Use find_free_slots to offer another time.")
    if p.get("allergies"):
        warnings.append(f"Allergic to {p['allergies']}.")
    body = {"patient_id": p["id"], "doctor_id": doctor["id"], "start_time": start.isoformat(),
            "end_time": end.isoformat(), "reason": args.get("reason") or None, "notes": args.get("notes") or None}
    lines = [["Patient", f"{p['full_name']} · {p['phone']}"], ["Doctor", doctor["name"]],
             ["When", f"{when(start)} – {clock(end)}"]]
    if args.get("reason"):
        lines.append(["Treatment", args["reason"]])
    return Prepared("Book appointment", lines, [{"method": "POST", "path": "/api/appointments", "json": body}],
                    warnings, f"book {p['full_name']} with {doctor['name']} {when(start)}")


STATUS_LABELS = {"confirmed": "Confirmed", "checked_in": "Checked in", "in_progress": "In treatment",
                 "completed": "Completed", "cancelled": "Cancelled", "no_show": "No-show", "scheduled": "Booked"}


async def prep_change_appointment(ctx: Ctx, args):
    a = await _appointment(ctx, args["appointment_id"])
    start, end = parse_dt(a["start_time"]), parse_dt(a["end_time"])
    body, lines, warnings = {}, [["Patient", a.get("patient_name")], ["Currently", f"{when(start)} with {a.get('doctor_name')}"]], []
    if args.get("new_date") or args.get("new_start_time") or args.get("duration_minutes"):
        d = parse_day(args["new_date"]) if args.get("new_date") else start.date()
        h, m = parse_clock(args["new_start_time"]) if args.get("new_start_time") else (start.hour, start.minute)
        new_start = datetime.combine(d, datetime.min.time()).replace(hour=h, minute=m)
        duration = int(args.get("duration_minutes") or (end - start).total_seconds() // 60)
        new_end = new_start + timedelta(minutes=duration)
        body.update(start_time=new_start.isoformat(), end_time=new_end.isoformat())
        lines.append(["New time", f"{when(new_start)} – {clock(new_end)}"])
        if new_start < ctx.now:
            warnings.append("The new time is in the past.")
    if args.get("doctor_id"):
        doctor = await ctx.doctor(args["doctor_id"])
        body["doctor_id"] = doctor["id"]
        lines.append(["New doctor", doctor["name"]])
    if args.get("status"):
        body["status"] = args["status"]
        lines.append(["Status", f"{STATUS_LABELS.get(a['status'], a['status'])} → {STATUS_LABELS.get(args['status'], args['status'])}"])
        if args["status"] == "cancelled":
            body["cancellation_reason"] = args.get("cancellation_reason") or "Cancelled via assistant"
            lines.append(["Reason", body["cancellation_reason"]])
    if not body:
        raise ToolError("Nothing to change: give a new date/time, doctor or status.")
    title = "Reschedule appointment" if "start_time" in body else "Update appointment"
    return Prepared(title, lines, [{"method": "PATCH", "path": f"/api/appointments/{a['id']}", "json": body}],
                    warnings, f"{title.lower()} for {a.get('patient_name')}")


async def prep_create_invoice(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    fees = (await ctx.clinic()).get("fee_schedule") or []
    items, lines, warnings = [], [["Patient", f"{p['full_name']} · {p['phone']}"]], []
    for raw in args.get("items") or []:
        desc = (raw.get("description") or "").strip()
        price = raw.get("unit_price")
        if price is None:
            price = _fee(fees, desc)
            if price is None:
                raise ToolError(f"No price for {desc!r} in the fee list. Ask the user for the amount.")
        qty = int(raw.get("quantity") or 1)
        tax = float(raw.get("tax_percent") or 0)
        items.append({"description": desc, "quantity": qty, "unit_price": float(price), "tax_percent": tax})
        lines.append([desc + (f" × {qty}" if qty > 1 else ""), rupees(price * qty * (1 + tax / 100))])
    if not items:
        raise ToolError("An invoice needs at least one item.")
    discount = float(args.get("discount") or 0)
    total = sum(i["unit_price"] * i["quantity"] * (1 + i["tax_percent"] / 100) for i in items) - discount
    if discount:
        lines.append(["Discount", "-" + rupees(discount)])
    lines.append(["Total", rupees(total)])
    body = {"patient_id": p["id"], "items": items, "discount": discount, "notes": args.get("notes") or None,
            "appointment_id": args.get("appointment_id") or None}
    if args.get("payment_amount"):
        amount, method = float(args["payment_amount"]), args.get("payment_method") or "cash"
        body["payment"] = {"amount": amount, "method": method}
        lines.append(["Paid now", f"{rupees(amount)} by {method.upper() if method in ('upi',) else method}"])
        if amount > total + 0.01:
            warnings.append("The payment is more than the total; it will be refused.")
    return Prepared("Create invoice", lines, [{"method": "POST", "path": "/api/billing/invoices", "json": body}],
                    warnings, f"invoice {rupees(total)} for {p['full_name']}")


async def prep_record_payment(ctx: Ctx, args):
    inv = await _invoice(ctx, args["invoice_id"])
    balance = round(inv["total"] - inv["amount_paid"], 2)
    amount, method = float(args["amount"]), args.get("method") or "cash"
    warnings = ["That's more than the balance; it will be refused."] if amount > balance + 0.01 else []
    lines = [["Invoice", f"{inv['invoice_number']} · {inv.get('patient_name')}"], ["Balance", rupees(balance)],
             ["Payment", f"{rupees(amount)} by {method}"]]
    return Prepared("Record payment", lines, [{"method": "POST", "path": f"/api/billing/invoices/{inv['id']}/payments",
                                               "json": {"amount": amount, "method": method,
                                                        "reference": args.get("reference") or None}}],
                    warnings, f"payment {rupees(amount)} on {inv['invoice_number']}")


async def prep_send_reminder(ctx: Ctx, args):
    a = await _appointment(ctx, args["appointment_id"])
    p = await ctx.patient(a["patient_id"])
    channel = args.get("channel") or "whatsapp"
    to = p.get("email") if channel == "email" else p.get("phone")
    if not to:
        raise ToolError(f"{p['full_name']} has no {'email address' if channel == 'email' else 'phone number'} on file.")
    lines = [["Patient", p["full_name"]], ["Appointment", f"{when(parse_dt(a['start_time']))} with {a.get('doctor_name')}"],
             ["Send by", f"{channel} to {to}"]]
    return Prepared("Send appointment reminder", lines,
                    [{"method": "POST", "path": f"/api/reminders/appointment/{a['id']}", "json": {"channel": channel}}],
                    [], f"{channel} reminder to {p['full_name']}")


async def prep_send_recalls(ctx: Ctx, args):
    ids = list(dict.fromkeys(args.get("patient_ids") or []))[:40]
    if not ids:
        raise ToolError("No patients given. Use recall_due to list patients due for a check-up.")
    channel = args.get("channel") or "email"
    names = []
    for pid in ids:
        p = await ctx.patient(pid)
        names.append(p["full_name"])
    lines = [["Patients", f"{len(names)}: " + ", ".join(names[:8]) + (f" and {len(names) - 8} more" if len(names) > 8 else "")],
             ["Send by", channel]]
    return Prepared("Send check-up recalls", lines,
                    [{"method": "POST", "path": f"/api/reminders/recall/{pid}", "json": {"channel": channel}} for pid in ids],
                    ["Patients without an email address on file will be skipped."] if channel == "email" else [],
                    f"{len(ids)} recall messages by {channel}")


async def prep_create_lab_case(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    doctor = await ctx.doctor(args["doctor_id"])
    body = {"patient_id": p["id"], "doctor_id": doctor["id"], "case_type": args["case_type"],
            "external_lab_name": args.get("lab_name") or None, "tooth_numbers": args.get("tooth_numbers") or None,
            "notes": args.get("notes") or None,
            "expected_delivery": parse_day(args["due_date"]).isoformat() if args.get("due_date") else None}
    lines = [["Patient", p["full_name"]], ["Doctor", doctor["name"]], ["Work", args["case_type"].replace("_", " ")]]
    for key, label in (("tooth_numbers", "Teeth"), ("external_lab_name", "Lab"), ("expected_delivery", "Due")):
        if body.get(key):
            lines.append([label, body[key]])
    return Prepared("New lab case", lines, [{"method": "POST", "path": "/api/lab-cases", "json": body}], [],
                    f"lab case for {p['full_name']}")


async def prep_update_lab_case(ctx: Ctx, args):
    cases = await ctx.get("/api/lab-cases")
    case = next((c for c in cases if c["id"] == args["case_id"]), None)
    if not case:
        raise ToolError("Lab case not found. Use lab_cases to get its id.")
    body = {k: v for k, v in {"status": args.get("status"), "notes": args.get("notes"),
                              "expected_delivery": args.get("expected_delivery")}.items() if v}
    if not body:
        raise ToolError("Nothing to change.")
    lines = [["Case", f"{case['case_type']} for {case.get('patient_name')}"]]
    if body.get("status"):
        lines.append(["Status", f"{case['status']} → {body['status']}"])
    if body.get("expected_delivery"):
        lines.append(["Due", body["expected_delivery"]])
    return Prepared("Update lab case", lines, [{"method": "PATCH", "path": f"/api/lab-cases/{case['id']}", "json": body}],
                    [], f"update lab case for {case.get('patient_name')}")


async def prep_record_stock(ctx: Ctx, args):
    items = await ctx.get("/api/inventory/items")
    item = next((i for i in items if i["id"] == args["item_id"]), None)
    if not item:
        matches = [i for i in items if str(args["item_id"]).lower() in i["name"].lower()]
        if len(matches) != 1:
            raise ToolError("Item not found or ambiguous. Use inventory to get its id.")
        item = matches[0]
    movement, qty = args["movement"], float(args["quantity"])
    after = item["quantity_on_hand"] + (qty if movement in ("receive", "adjust") else -qty)
    lines = [["Item", item["name"]], ["Change", f"{'Used' if movement == 'consume' else 'Received' if movement == 'receive' else 'Corrected by'} {qty:g} {item['unit']}"],
             ["Stock after", f"{after:g} {item['unit']}"]]
    warnings = ["That's more than is in stock; it will be refused."] if after < 0 else []
    return Prepared("Update stock", lines, [{"method": "POST", "path": "/api/inventory/movements",
                                             "json": {"item_id": item["id"], "movement_type": movement, "quantity": qty,
                                                      "notes": args.get("notes") or "Via assistant"}}],
                    warnings, f"stock {movement} {qty:g} {item['name']}")


async def prep_add_to_waitlist(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    body = {"patient_id": p["id"], "reason": args.get("reason") or None,
            "preferred_date": parse_day(args["preferred_date"]).isoformat() if args.get("preferred_date") else None}
    lines = [["Patient", p["full_name"]]]
    if args.get("doctor_id"):
        doctor = await ctx.doctor(args["doctor_id"])
        body["doctor_id"] = doctor["id"]
        lines.append(["Doctor", doctor["name"]])
    if body["preferred_date"]:
        lines.append(["From", body["preferred_date"]])
    if body["reason"]:
        lines.append(["Reason", body["reason"]])
    return Prepared("Add to waitlist", lines, [{"method": "POST", "path": "/api/waitlist", "json": body}], [],
                    f"waitlist {p['full_name']}")


def allergy_clashes(allergies: str, prescription: str) -> list:
    if not allergies or not prescription:
        return []
    return [f"Prescription may clash with the recorded allergy ({allergies})."
            for allergy, drug in ALLERGY_CLASHES if allergy.search(allergies) and drug.search(prescription)][:1]


async def prep_add_clinical_note(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    note = (args.get("note") or "").strip()
    if not note:
        raise ToolError("The note is empty.")
    rx = (args.get("prescription") or "").strip()
    lines = [["Patient", p["full_name"]], ["Note", short(note, 400)]]
    if rx:
        lines.append(["Prescription", short(rx, 300)])
    return Prepared("Add clinical note", lines, [{"method": "POST", "path": "/api/clinical-notes",
                                                  "json": {"patient_id": p["id"], "note": note, "prescription": rx or None,
                                                           "appointment_id": args.get("appointment_id") or None}}],
                    allergy_clashes(p.get("allergies"), rx), f"clinical note for {p['full_name']}")


async def prep_add_tooth_findings(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    findings = args.get("findings") or []
    if not findings:
        raise ToolError("No findings given.")
    requests, lines = [], [["Patient", p["full_name"]]]
    for f in findings[:16]:
        body = {"patient_id": p["id"], "tooth_number": int(f["tooth_number"]), "condition": f["condition"],
                "surface": f.get("surface") or None, "notes": f.get("notes") or None}
        requests.append({"method": "POST", "path": "/api/dental-chart", "json": body})
        lines.append([f"Tooth {body['tooth_number']}", body["condition"].replace("_", " ")
                      + (f" ({body['surface']})" if body["surface"] else "") + (f": {body['notes']}" if body["notes"] else "")])
    return Prepared("Record tooth findings", lines, requests, [], f"{len(requests)} tooth findings for {p['full_name']}")


async def prep_create_treatment_plan(ctx: Ctx, args):
    p = await ctx.patient(args["patient_id"])
    fees = (await ctx.clinic()).get("fee_schedule") or []
    items, lines, total = [], [["Patient", p["full_name"]], ["Plan", args["title"]]], 0.0
    for raw in args.get("items") or []:
        cost = raw.get("cost")
        if cost is None:
            cost = _fee(fees, raw["description"]) or 0.0
        item = {"description": raw["description"], "cost": float(cost),
                "tooth_number": int(raw["tooth_number"]) if raw.get("tooth_number") else None}
        items.append(item)
        total += item["cost"]
        lines.append([raw["description"] + (f" (tooth {item['tooth_number']})" if item["tooth_number"] else ""),
                      rupees(item["cost"]) if item["cost"] else "price not set"])
    lines.append(["Estimated total", rupees(total)])
    return Prepared("Create treatment plan", lines, [{"method": "POST", "path": "/api/treatment-plans",
                                                      "json": {"patient_id": p["id"], "title": args["title"],
                                                               "notes": args.get("notes") or None, "items": items}}],
                    [], f"treatment plan for {p['full_name']}")


# ---------- registry ----------

@dataclass
class Tool:
    name: str
    description: str
    properties: dict
    required: list
    roles: set
    run: Callable[[Ctx, dict], Awaitable[Any]] = None       # read tools
    prepare: Callable[[Ctx, dict], Awaitable[Prepared]] = None  # change tools
    link: Callable[[dict], Optional[str]] = None             # where to go after it's done

    def declaration(self):
        return {"name": self.name, "description": self.description,
                "parameters": {"type": "object", "properties": self.properties, "required": self.required}}


S = {"type": "string"}
I = {"type": "integer"}
N = {"type": "number"}
B = {"type": "boolean"}


def _s(desc, enum=None):
    out = {"type": "string", "description": desc}
    if enum:
        out["enum"] = enum
    return out


PATIENT_ID = _s("Patient id from find_patients")
DOCTOR_ID = _s("Doctor id from the doctors list")
DATE = _s("Date as YYYY-MM-DD")

TOOLS = [
    Tool("find_patients", "Search patients by part of a name or phone number.", {"query": _s("Name or phone digits")},
         ["query"], STAFF, run=find_patients),
    Tool("patient_overview", "Everything about one patient: details, allergies, visits, dues, and for clinical staff "
         "notes, tooth chart and treatment plans.", {"patient_id": PATIENT_ID}, ["patient_id"], STAFF, run=patient_overview),
    Tool("day_schedule", "Appointments on a date, optionally for one doctor.",
         {"date": DATE, "doctor_id": DOCTOR_ID}, [], STAFF, run=day_schedule),
    Tool("find_free_slots", "Free start times for a doctor on a date.",
         {"doctor_id": DOCTOR_ID, "date": DATE, "duration_minutes": I,
          "earliest": _s("HH:MM, default 09:00"), "latest": _s("HH:MM, default 20:00")},
         ["doctor_id", "date"], STAFF, run=find_free_slots),
    Tool("clinic_today", "Today's numbers: visits, collections, dues, and what needs attention (lab, stock, birthdays, recalls).",
         {}, [], STAFF, run=clinic_today),
    Tool("invoices", "Find invoices and dues. Use outstanding_only for unpaid balances.",
         {"status": _s("Invoice status", ["unpaid", "partially_paid", "paid"]), "outstanding_only": B,
          "search": _s("Patient name, phone or invoice number"), "patient_id": PATIENT_ID,
          "date_from": DATE, "date_to": DATE, "min_balance": N, "limit": I}, [], STAFF, run=invoices),
    Tool("business_report", "Collections, treatments, payment methods, doctors, no-shows and dues ageing for a period. "
         "Defaults to this month.", {"date_from": DATE, "date_to": DATE}, [], REPORTS, run=business_report),
    Tool("lab_cases", "Lab work (crowns, bridges, aligners...) with status and due dates.",
         {"status": _s("Filter", ["submitted", "in_progress", "quality_check", "ready", "delivered", "cancelled"]),
          "patient_id": PATIENT_ID}, [], STAFF, run=lab_cases),
    Tool("inventory", "Stock items with quantities; low_stock_only for items at or below reorder level.",
         {"low_stock_only": B, "search": _s("Part of the item name")}, [], STAFF, run=inventory),
    Tool("recall_due", "Patients due for a check-up (no visit in N months and nothing booked).",
         {"months": I}, [], STAFF, run=recall_due),
    Tool("waitlist", "Patients waiting for an earlier slot.", {}, [], STAFF, run=waitlist),
    Tool("fee_list", "The clinic's treatment prices, working hours and contact details.", {}, [], STAFF, run=fee_list),

    Tool("register_patient", "Prepare registering a new patient (needs name and mobile).",
         {"full_name": S, "phone": S, "gender": _s("Gender", ["Male", "Female", "Other"]), "age_years": I,
          "date_of_birth": DATE, "email": S, "allergies": S, "medical_history": S, "chief_complaint": S, "address": S},
         ["full_name", "phone"], STAFF, prepare=prep_register_patient, link=lambda r: f"/patients/{r['id']}"),
    Tool("book_appointment", "Prepare booking an appointment. Check free slots first if unsure.",
         {"patient_id": PATIENT_ID, "doctor_id": DOCTOR_ID, "date": DATE, "start_time": _s("HH:MM, 24-hour"),
          "duration_minutes": I, "reason": _s("Treatment or reason"), "notes": S},
         ["patient_id", "doctor_id", "date", "start_time"], STAFF, prepare=prep_book_appointment,
         link=lambda r: f"/appointments?date={str(r.get('start_time', ''))[:10]}"),
    Tool("change_appointment", "Prepare rescheduling, changing doctor, or setting status (confirmed, checked_in, "
         "in_progress, completed, cancelled, no_show).",
         {"appointment_id": S, "new_date": DATE, "new_start_time": _s("HH:MM, 24-hour"), "duration_minutes": I,
          "doctor_id": DOCTOR_ID,
          "status": _s("New status", ["confirmed", "checked_in", "in_progress", "completed", "cancelled", "no_show"]),
          "cancellation_reason": S}, ["appointment_id"], STAFF, prepare=prep_change_appointment,
         link=lambda r: f"/appointments?date={str(r.get('start_time', ''))[:10]}"),
    Tool("create_invoice", "Prepare an invoice. Prices fill from the fee list when unit_price is omitted. "
         "Optionally record a payment taken now.",
         {"patient_id": PATIENT_ID, "appointment_id": S,
          "items": {"type": "array", "items": {"type": "object", "properties": {
              "description": S, "quantity": I, "unit_price": N, "tax_percent": N}, "required": ["description"]}},
          "discount": N, "notes": S, "payment_amount": N,
          "payment_method": _s("How they paid", ["cash", "upi", "card", "bank_transfer", "other"])},
         ["patient_id", "items"], BILLING, prepare=prep_create_invoice, link=lambda r: f"/billing?invoice={r['id']}"),
    Tool("record_payment", "Prepare recording a payment against an invoice.",
         {"invoice_id": S, "amount": N, "method": _s("How they paid", ["cash", "upi", "card", "bank_transfer", "other"]),
          "reference": S}, ["invoice_id", "amount"], BILLING, prepare=prep_record_payment,
         link=lambda r: f"/billing?invoice={r['id']}"),
    Tool("send_reminder", "Prepare sending an appointment reminder by email, WhatsApp or SMS.",
         {"appointment_id": S, "channel": _s("Channel", ["email", "whatsapp", "sms"])},
         ["appointment_id", "channel"], STAFF, prepare=prep_send_reminder),
    Tool("send_recalls", "Prepare check-up recall messages to several patients (max 40).",
         {"patient_ids": {"type": "array", "items": S}, "channel": _s("Channel", ["email", "whatsapp", "sms"])},
         ["patient_ids", "channel"], STAFF, prepare=prep_send_recalls, link=lambda r: "/recalls"),
    Tool("create_lab_case", "Prepare a new lab case.",
         {"patient_id": PATIENT_ID, "doctor_id": DOCTOR_ID,
          "case_type": _s("Type", ["crown", "bridge", "implant", "denture", "aligner", "other"]),
          "lab_name": S, "tooth_numbers": _s("e.g. 36 or 11,21"), "due_date": DATE, "notes": S},
         ["patient_id", "doctor_id", "case_type"], STAFF, prepare=prep_create_lab_case, link=lambda r: "/lab"),
    Tool("update_lab_case", "Prepare changing a lab case's status or due date.",
         {"case_id": S, "status": _s("Status", ["submitted", "in_progress", "quality_check", "ready", "delivered", "cancelled"]),
          "expected_delivery": DATE, "notes": S}, ["case_id"], STAFF, prepare=prep_update_lab_case, link=lambda r: "/lab"),
    Tool("record_stock", "Prepare a stock change: consume (used), receive (new stock) or adjust (signed correction).",
         {"item_id": _s("Item id from inventory"), "movement": _s("Kind", ["consume", "receive", "adjust"]),
          "quantity": N, "notes": S}, ["item_id", "movement", "quantity"], STAFF, prepare=prep_record_stock,
         link=lambda r: "/stocks"),
    Tool("add_to_waitlist", "Prepare adding a patient to the waitlist for an earlier slot.",
         {"patient_id": PATIENT_ID, "doctor_id": DOCTOR_ID, "preferred_date": DATE, "reason": S},
         ["patient_id"], STAFF, prepare=prep_add_to_waitlist, link=lambda r: "/waitlist"),
    Tool("add_clinical_note", "Prepare a clinical note with an optional prescription, written as the doctor said it. "
         "Use Indian dosing notation, e.g. 'Tab. Ibuprofen 400 mg · 1-0-1 after food × 3 days'.",
         {"patient_id": PATIENT_ID, "note": S, "prescription": S, "appointment_id": S},
         ["patient_id", "note"], CLINICAL, prepare=prep_add_clinical_note, link=lambda r: f"/patients/{r['patient_id']}"),
    Tool("add_tooth_findings", "Prepare tooth chart findings (FDI numbering 11-48).",
         {"patient_id": PATIENT_ID, "findings": {"type": "array", "items": {"type": "object", "properties": {
             "tooth_number": I, "condition": _s("Condition", ["healthy", "caries", "filled", "crown", "implant", "bridge",
                                                              "root_canal", "extracted", "missing"]),
             "surface": _s("e.g. MO, DO, occlusal"), "notes": S}, "required": ["tooth_number", "condition"]}}},
         ["patient_id", "findings"], CLINICAL, prepare=prep_add_tooth_findings,
         link=lambda r: f"/patients/{r['patient_id']}"),
    Tool("create_treatment_plan", "Prepare a treatment plan; costs fill from the fee list when omitted.",
         {"patient_id": PATIENT_ID, "title": S, "notes": S, "items": {"type": "array", "items": {"type": "object", "properties": {
             "description": S, "tooth_number": I, "cost": N}, "required": ["description"]}}},
         ["patient_id", "title", "items"], CLINICAL, prepare=prep_create_treatment_plan,
         link=lambda r: f"/patients/{r['patient_id']}"),
]

BY_NAME = {t.name: t for t in TOOLS}


def for_role(role: str) -> list:
    return [t for t in TOOLS if role in t.roles]

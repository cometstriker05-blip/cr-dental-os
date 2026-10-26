from tests.conftest import login


def _invoice(client, headers, patient, items):
    res = client.post("/api/billing/invoices", headers=headers, json={"patient_id": patient.id, "items": items})
    assert res.status_code == 200, res.text
    return res.json()


def test_invoice_totals_include_tax(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [
        {"description": "Scaling", "quantity": 1, "unit_price": 1000, "tax_percent": 18},
        {"description": "X-ray", "quantity": 2, "unit_price": 250},
    ])
    assert inv["subtotal"] == 1500
    assert inv["tax_total"] == 180
    assert inv["total"] == 1680
    assert inv["status"] == "unpaid"


def test_partial_then_full_payment(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [{"description": "RCT", "unit_price": 5000}])
    part = client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                       json={"amount": 2000, "method": "upi"}).json()
    assert part["status"] == "partially_paid"
    assert part["amount_paid"] == 2000
    full = client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                       json={"amount": 3000, "method": "cash"}).json()
    assert full["status"] == "paid"


def test_overpayment_and_negative_rejected(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [{"description": "Filling", "unit_price": 800}])
    over = client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                       json={"amount": 900, "method": "cash"})
    assert over.status_code == 400
    neg = client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                      json={"amount": -10, "method": "cash"})
    assert neg.status_code == 422


def test_zero_total_invoice_is_paid(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [{"description": "Free consult", "unit_price": 0}])
    assert inv["status"] == "paid"


def test_doctor_cannot_create_invoice(client, doctor, patient):
    headers = login(client, doctor.email)
    res = client.post("/api/billing/invoices", headers=headers,
                      json={"patient_id": patient.id, "items": [{"description": "X", "unit_price": 1}]})
    assert res.status_code == 403


def test_invoice_numbers_are_sequential_per_financial_year(client, admin_headers, patient):
    from app.routers.billing_router import _financial_year
    from datetime import date
    assert _financial_year(date(2026, 9, 24)) == "26-27"
    assert _financial_year(date(2027, 3, 31)) == "26-27"
    assert _financial_year(date(2027, 4, 1)) == "27-28"

    a = _invoice(client, admin_headers, patient, [{"description": "A", "unit_price": 100}])
    b = _invoice(client, admin_headers, patient, [{"description": "B", "unit_price": 100}])
    prefix, seq_a = a["invoice_number"].rsplit("/", 1)
    assert prefix.startswith("INV/")  # INVOICE_PREFIX unset in tests
    assert b["invoice_number"] == f"{prefix}/{int(seq_a) + 1:04d}"


def test_tax_defaults_to_zero(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [{"description": "Consultation", "unit_price": 500}])
    assert inv["tax_total"] == 0
    assert inv["total"] == 500


def test_discount_and_payment_at_creation(client, admin_headers, patient):
    res = client.post("/api/billing/invoices", headers=admin_headers, json={
        "patient_id": patient.id,
        "items": [{"description": "Crown", "unit_price": 8000}],
        "discount": 500,
        "payment": {"amount": 7500, "method": "upi", "reference": "UPI123"},
    })
    inv = res.json()
    assert res.status_code == 200, res.text
    assert inv["total"] == 7500
    assert inv["status"] == "paid"
    assert inv["patient_name"] == "Priya Sharma"
    assert inv["payments"][0]["method"] == "upi"


def test_discount_cannot_exceed_amount(client, admin_headers, patient):
    res = client.post("/api/billing/invoices", headers=admin_headers, json={
        "patient_id": patient.id, "items": [{"description": "X", "unit_price": 100}], "discount": 200,
    })
    assert res.status_code == 400


def test_unknown_payment_method_rejected(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [{"description": "X", "unit_price": 100}])
    res = client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                      json={"amount": 50, "method": "bitcoin"})
    assert res.status_code == 422


def test_void_payment_restores_balance(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [{"description": "X", "unit_price": 1000}])
    paid = client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                       json={"amount": 1000, "method": "cash"}).json()
    assert paid["status"] == "paid"
    voided = client.delete(f"/api/billing/payments/{paid['payments'][0]['id']}", headers=admin_headers).json()
    assert voided["status"] == "unpaid"
    assert voided["amount_paid"] == 0


def test_search_and_summary(client, admin_headers, patient):
    inv = _invoice(client, admin_headers, patient, [{"description": "X", "unit_price": 1000}])
    client.post(f"/api/billing/invoices/{inv['id']}/payments", headers=admin_headers,
                json={"amount": 400, "method": "card"})
    assert len(client.get("/api/billing/invoices?search=priya", headers=admin_headers).json()) == 1
    assert len(client.get("/api/billing/invoices?search=nobody", headers=admin_headers).json()) == 0
    assert len(client.get("/api/billing/invoices?outstanding=true", headers=admin_headers).json()) == 1
    s = client.get("/api/billing/summary", headers=admin_headers).json()
    assert s["collected_today"] == 400
    assert s["outstanding_total"] == 600
    assert s["by_method_this_month"] == {"card": 400}

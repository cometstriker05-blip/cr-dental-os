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

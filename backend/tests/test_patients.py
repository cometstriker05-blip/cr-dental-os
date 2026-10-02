from tests.conftest import at


def test_create_and_search_patient(client, admin_headers):
    res = client.post("/api/patients", headers=admin_headers, json={"full_name": "Karthik Raman", "phone": "9840012345"})
    assert res.status_code == 200, res.text
    by_name = client.get("/api/patients?search=karthik", headers=admin_headers).json()
    by_phone = client.get("/api/patients?search=98400", headers=admin_headers).json()
    assert [p["full_name"] for p in by_name] == ["Karthik Raman"]
    assert [p["full_name"] for p in by_phone] == ["Karthik Raman"]


def test_delete_blank_patient(client, admin_headers, patient):
    assert client.delete(f"/api/patients/{patient.id}", headers=admin_headers).status_code == 200
    assert client.get(f"/api/patients/{patient.id}", headers=admin_headers).status_code == 404


def test_cannot_delete_patient_with_history(client, admin_headers, patient, doctor):
    client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": at(10), "end_time": at(10, 30),
    })
    res = client.delete(f"/api/patients/{patient.id}", headers=admin_headers)
    assert res.status_code == 409
    assert "appointments" in res.json()["detail"]
    assert client.get(f"/api/patients/{patient.id}", headers=admin_headers).status_code == 200


def test_appointment_list_includes_names(client, admin_headers, patient, doctor):
    client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": at(10), "end_time": at(10, 30),
    })
    appts = client.get("/api/appointments", headers=admin_headers).json()
    assert appts[0]["patient_name"] == "Priya Sharma"
    assert appts[0]["patient_phone"] == "9876543210"
    assert appts[0]["doctor_name"] == "Dr. Test"


def test_conflict_message_names_the_clash(client, admin_headers, patient, doctor):
    client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": at(10), "end_time": at(10, 30),
    })
    res = client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": at(10, 15), "end_time": at(10, 45),
    })
    assert res.status_code == 409
    assert "10:00 am–10:30 am" in res.json()["detail"]
    assert "Priya Sharma" in res.json()["detail"]


def test_patient_list_shows_visits_and_balance(client, admin_headers, patient, doctor):
    client.post("/api/appointments", headers=admin_headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": at(10), "end_time": at(10, 30),
    })
    client.post("/api/billing/invoices", headers=admin_headers, json={
        "patient_id": patient.id, "items": [{"description": "Scaling", "unit_price": 1200}],
    })
    row = client.get("/api/patients", headers=admin_headers).json()[0]
    assert row["next_visit"] is not None
    assert row["last_visit"] is None
    assert row["balance_due"] == 1200


def test_search_ignores_phone_spacing(client, admin_headers, patient):
    assert len(client.get("/api/patients?search=98765 43210", headers=admin_headers).json()) == 1


def test_timeline_includes_note_author(client, db, doctor, patient):
    from tests.conftest import login
    headers = login(client, doctor.email)
    res = client.post("/api/clinical-notes", headers=headers, json={"patient_id": patient.id, "note": "Caries on 36"})
    assert res.status_code == 200, res.text
    tl = client.get(f"/api/patients/{patient.id}/timeline", headers=headers).json()
    assert tl["clinical_notes"][0]["doctor_name"] == "Dr. Test"


def test_blank_name_rejected(client, admin_headers):
    assert client.post("/api/patients", headers=admin_headers, json={"full_name": "  ", "phone": "9"}).status_code == 400


def test_search_treats_percent_and_underscore_literally(client, admin_headers, patient):
    # A bare % or _ used to act as a wildcard and match every patient.
    for term in ("%", "%%%", "_"):
        r = client.get("/api/patients", headers=admin_headers, params={"search": term})
        assert r.status_code == 200 and r.json() == [], term
    assert client.get("/api/patients", headers=admin_headers, params={"search": patient.full_name[:4]}).json()
    assert client.get("/api/billing/invoices", headers=admin_headers, params={"search": "%"}).json() == []

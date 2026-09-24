from tests.conftest import at


def _book(client, headers, patient, doctor, start, end, **extra):
    return client.post("/api/appointments", headers=headers, json={
        "patient_id": patient.id, "doctor_id": doctor.id, "start_time": start, "end_time": end, **extra,
    })


def test_book_appointment(client, admin_headers, patient, doctor):
    res = _book(client, admin_headers, patient, doctor, at(10), at(10, 30))
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "scheduled"


def test_doctor_double_booking_rejected(client, admin_headers, patient, doctor):
    assert _book(client, admin_headers, patient, doctor, at(10), at(11)).status_code == 200
    overlap = _book(client, admin_headers, patient, doctor, at(10, 30), at(11, 30))
    assert overlap.status_code == 409
    # Back-to-back is fine.
    assert _book(client, admin_headers, patient, doctor, at(11), at(11, 30)).status_code == 200


def test_cancelled_slot_can_be_rebooked(client, admin_headers, patient, doctor):
    first = _book(client, admin_headers, patient, doctor, at(15), at(16)).json()
    assert client.delete(f"/api/appointments/{first['id']}", headers=admin_headers).status_code == 200
    assert _book(client, admin_headers, patient, doctor, at(15), at(16)).status_code == 200


def test_end_before_start_rejected(client, admin_headers, patient, doctor):
    assert _book(client, admin_headers, patient, doctor, at(12), at(11)).status_code == 400


def test_reschedule_into_conflict_rejected(client, admin_headers, patient, doctor):
    _book(client, admin_headers, patient, doctor, at(9), at(10))
    second = _book(client, admin_headers, patient, doctor, at(13), at(14)).json()
    res = client.patch(f"/api/appointments/{second['id']}", headers=admin_headers,
                       json={"start_time": at(9, 30), "end_time": at(10, 30)})
    assert res.status_code == 409


def test_status_lifecycle(client, admin_headers, patient, doctor):
    appt = _book(client, admin_headers, patient, doctor, at(10), at(10, 30)).json()
    for status in ["confirmed", "checked_in", "in_progress", "completed"]:
        res = client.patch(f"/api/appointments/{appt['id']}", headers=admin_headers, json={"status": status})
        assert res.status_code == 200
        assert res.json()["status"] == status


def test_requires_auth(client):
    assert client.get("/api/appointments").status_code == 401

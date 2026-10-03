from app.observability import scrub_event


def test_error_reports_carry_no_patient_details():
    event = {
        "request": {
            "url": "https://cr-dental-api.vercel.app/api/patients?search=Meena%209840012345",
            "query_string": "search=Meena%209840012345",
            "data": {"full_name": "Meena R", "phone": "9840012345"},
            "headers": {"Authorization": "Bearer abc"},
            "cookies": {"session": "x"},
            "method": "GET",
        },
        "user": {"email": "doctor@clinic.in"},
        "exception": {"values": [{"type": "ValueError"}]},
    }
    out = scrub_event(event)
    assert out["request"] == {"url": "https://cr-dental-api.vercel.app/api/patients", "method": "GET"}
    assert "user" not in out
    assert out["exception"]["values"][0]["type"] == "ValueError"

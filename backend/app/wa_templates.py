"""
Creates the WhatsApp message templates Dental OS uses, on the clinic's WhatsApp
Business Account. Meta only delivers clinic-started messages outside the 24-hour
reply window as approved templates; utility templates are usually approved in minutes.

Run once per WhatsApp Business Account (PowerShell):
    $env:WA_TOKEN="..."; $env:WA_WABA_ID="..."; $env:PUBLIC_APP_URL="https://your-app"
    python -m app.wa_templates
"""
import os
import sys

import httpx


def main():
    token, waba, url = os.getenv("WA_TOKEN"), os.getenv("WA_WABA_ID"), (os.getenv("PUBLIC_APP_URL") or "").rstrip("/")
    if not (token and waba and url):
        sys.exit("Set WA_TOKEN, WA_WABA_ID and PUBLIC_APP_URL first.")

    def body(text, *examples):
        return {"type": "BODY", "text": text, "example": {"body_text": [list(examples)]}}

    def link(label, path, sample):
        return {"type": "BUTTONS", "buttons": [{"type": "URL", "text": label, "url": f"{url}{path}{{{{1}}}}", "example": [f"{url}{path}{sample}"]}]}

    def quick(*titles):
        return {"type": "BUTTONS", "buttons": [{"type": "QUICK_REPLY", "text": t} for t in titles]}

    templates = [
        ("booking_details", [
            body("Hi {{1}}! Thanks for calling {{2}}. To book your visit ({{3}}), please fill in a few details. It takes about a minute.",
                 "Karthik", "Demo Dental Care", "tomorrow, 10:30 am"),
            link("Fill in details", "/f/", "sampletoken123?c=demo"),
        ]),
        ("appointment_confirmed", [
            body("Your appointment is confirmed.\n\n{{1}}\n{{2}} with {{3}}\n{{4}}\n\nReply here if you need to change it.",
                 "Karthik Raja", "tomorrow, 10:30 am", "Dr. Anitha Rao", "12, 2nd Main Road, Velachery, Chennai"),
        ]),
        ("suggest_time", [
            body("Sorry, {{1}} is no longer free. Would {{2}} work for you?", "tomorrow, 10:30 am", "tomorrow, 12:00 pm"),
            quick("Yes, that works", "Please call me"),
        ]),
        ("appointment_reminder", [
            body("Reminder: {{1}}'s appointment at {{2}} is {{3}}.", "Karthik Raja", "Demo Dental Care", "tomorrow, 10:30 am"),
            quick("I'll be there", "Reschedule"),
        ]),
        ("clinic_message", [body("Message from {{1}}:\n\n{{2}}", "Demo Dental Care", "Please bring your old X-rays.")]),
        ("prescription_ready", [
            body("Hi {{1}}, your prescription from {{2}} is ready.", "Karthik", "Dr. Anitha Rao"),
            link("Open prescription", "/api/public/rx/", "sampletoken123/prescription.pdf"),
        ]),
    ]
    for name, components in templates:
        r = httpx.post(f"https://graph.facebook.com/v23.0/{waba}/message_templates",
                       headers={"Authorization": f"Bearer {token}"}, timeout=30,
                       json={"name": name, "language": "en", "category": "UTILITY", "components": components})
        j = r.json() if r.content else {}
        err = (j.get("error") or {})
        print(f"{'OK  ' if r.is_success else 'FAIL'} {name}: {j.get('status') or err.get('error_user_msg') or err.get('message') or r.status_code}")
    print("\nCheck approval in WhatsApp Manager -> Message templates.")


if __name__ == "__main__":
    main()

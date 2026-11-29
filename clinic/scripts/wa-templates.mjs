// Creates the WhatsApp message templates Dental OS uses, on the clinic's WhatsApp Business Account.
// Meta only delivers clinic-started messages (outside the 24-hour reply window) as approved templates.
// Utility templates are usually approved within minutes.
//
// Usage (PowerShell):
//   $env:WA_TOKEN="..."; $env:WA_WABA_ID="..."; $env:APP_URL="https://your-address"; npm run wa:templates

const { WA_TOKEN, WA_WABA_ID, APP_URL } = process.env;
if (!WA_TOKEN || !WA_WABA_ID || !APP_URL) {
  console.error("Set WA_TOKEN, WA_WABA_ID and APP_URL first.");
  process.exit(1);
}

const body = (text, examples) => ({ type: "BODY", text, example: { body_text: [examples] } });
const quick = (...titles) => ({ type: "BUTTONS", buttons: titles.map((text) => ({ type: "QUICK_REPLY", text })) });
const link = (text, path) => ({ type: "BUTTONS", buttons: [{ type: "URL", text, url: `${APP_URL.replace(/\/$/, "")}/d/{{1}}`, example: [`${APP_URL}/d/${path}`] }] });

const templates = [
  {
    name: "booking_details",
    components: [
      body("Hi {{1}}! Thanks for calling {{2}}. To book your visit ({{3}}), please fill in a few details. It takes about a minute.", ["Karthik", "Demo Dental Care", "today, 5:30 pm"]),
      { type: "BUTTONS", buttons: [{ type: "URL", text: "Complete booking", url: `${APP_URL.replace(/\/$/, "")}/f/{{1}}`, example: [`${APP_URL}/f/sampletoken123`] }] },
    ],
  },
  { name: "appointment_confirmed", components: [body("Your appointment is confirmed.\n\n{{1}}\n{{2}} with {{3}}\n{{4}}\n\nReply here if you need to change it.", ["Karthik Raja", "today, 5:30 pm", "Dr. A. Kumar", "12, 2nd Main Road, Velachery, Chennai 600042"])] },
  { name: "suggest_time", components: [body("Sorry, {{1}} is no longer free. Would {{2}} work for you?", ["12:00 pm", "today, 4:30 pm"]), quick("Yes, that works", "Please call me")] },
  { name: "appointment_reminder", components: [body("Reminder: {{1}}'s appointment at {{2}} is {{3}}.", ["Karthik Raja", "Demo Dental Care", "tomorrow, 5:30 pm"]), quick("I'll be there", "Reschedule")] },
  { name: "clinic_message", components: [body("Message from {{1}}:\n\n{{2}}", ["Demo Dental Care", "Please bring any old X-rays you have."])] },
  { name: "prescription_ready", components: [body("Hi {{1}}, your prescription from {{2}} is ready.", ["Karthik", "Dr. A. Kumar"]), link("Open prescription", "sampletoken123/prescription.pdf")] },
  { name: "payment_receipt", components: [body("Thank you! We received {{1}} by {{2}} at {{3}}.", ["₹1,500", "UPI", "Demo Dental Care"]), link("Open receipt", "sampletoken123/receipt.pdf")] },
  { name: "lab_work_ready", components: [body("Good news, {{1}}: your {{2}} is ready at {{3}}. Reply here or call {{4}} to book the fitting.", ["Lakshmi", "crown", "Demo Dental Care", "044 4000 0000"])] },
];

for (const t of templates) {
  const res = await fetch(`https://graph.facebook.com/v23.0/${WA_WABA_ID}/message_templates`, {
    method: "POST",
    headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: t.name, language: "en", category: "UTILITY", components: t.components }),
  });
  const j = await res.json().catch(() => ({}));
  console.log(res.ok ? `✓ ${t.name}: ${j.status ?? "submitted"}` : `✗ ${t.name}: ${j?.error?.error_user_msg || j?.error?.message || res.status}`);
}
console.log("\nCheck approval status in WhatsApp Manager → Message templates.");

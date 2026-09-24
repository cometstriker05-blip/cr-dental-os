"use client";

/** Last-resort fallback when the root layout itself fails; must render its own <html>. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#0b0d12", color: "#f2f2f2", margin: 0 }}>
        <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 24, marginBottom: 8 }}>CR Dental Care — Clinic OS</h1>
          <p style={{ opacity: 0.7, marginBottom: 24 }}>The app couldn't load. Your data is safe.</p>
          <button
            onClick={reset}
            style={{ background: "#e5534b", color: "white", border: 0, borderRadius: 8, padding: "10px 20px", fontWeight: 600, cursor: "pointer" }}
          >
            Reload
          </button>
        </div>
      </body>
    </html>
  );
}

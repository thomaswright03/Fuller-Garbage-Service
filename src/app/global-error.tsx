"use client";

/** Last-resort page if the whole app shell fails to load. Plain on purpose: it can't rely on the app's styles. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0, padding: 24, textAlign: "center", background: "#f6f7f9", color: "#0f172a" }}>
        <div style={{ maxWidth: 380 }}>
          <div style={{ fontWeight: 700, color: "#15803d" }}>The Garbage Service</div>
          <h1 style={{ fontSize: 22, margin: "12px 0 8px" }}>We can&apos;t reach the server right now</h1>
          <p style={{ color: "#475569", lineHeight: 1.5 }}>Anything you already saved is safe. Wait a moment, then try again.</p>
          <button type="button" onClick={() => reset()} style={{ marginTop: 16, background: "#15803d", color: "#fff", border: 0, borderRadius: 10, padding: "12px 22px", fontSize: 16, fontWeight: 600 }}>Try again</button>
        </div>
      </body>
    </html>
  );
}

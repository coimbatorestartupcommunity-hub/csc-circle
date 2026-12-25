"use client";

/** The last safety net: the layout of the whole site failed, so this page brings its own html and styles. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, fontFamily: "system-ui, sans-serif", color: "#111827", textAlign: "center" }}>
        <main role="alert" style={{ maxWidth: 440 }}>
          <title>This page could not be loaded · Coimbatore Startup Community</title>
          <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>This page could not be loaded</h1>
          <p style={{ margin: "0 0 24px", lineHeight: 1.6 }}>The connection was interrupted for a moment. Your data is safe. Please try again.</p>
          <button type="button" onClick={() => retry()} style={{ height: 48, padding: "0 24px", border: 0, borderRadius: 8, background: "#111827", color: "#ffffff", fontSize: 15, cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

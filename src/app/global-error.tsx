"use client";

/**
 * Último recurso si falla el diseño raíz: HTML mínimo, sin depender de estilos del Campus.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es-CO">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#0f1747", color: "#0f1747" }}>
        <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 20 }}>
          <div style={{ background: "#fff", borderRadius: 24, padding: 32, maxWidth: 420, textAlign: "center" }}>
            <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>No pudimos cargar esta página</h1>
            <p style={{ color: "#4a5072", margin: 0 }}>
              Intenta de nuevo en un momento. Si vuelve a pasar, escríbele a Secretaría
              {error.digest ? ` y menciona el código ${error.digest}` : ""}.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{
                marginTop: 20,
                minHeight: 44,
                padding: "0 22px",
                borderRadius: 999,
                border: 0,
                background: "#0f1747",
                color: "#fff",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              Intentar de nuevo
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}

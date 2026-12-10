"use client";

import { useEffect } from "react";
import { LunitaEmblem } from "@/components/ui/LunitaEmblem";
import { PillButton } from "@/components/ui/PillButton";

/**
 * Error inesperado en cualquier página: mensaje claro en español y una salida,
 * en lugar de la pantalla técnica en inglés de Next.js.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="block-navy grid min-h-dvh place-items-center px-5 py-16">
      <div className="card card-lg w-full max-w-md text-center">
        <LunitaEmblem size={64} className="mx-auto mb-4" />
        <p className="kicker justify-center">
          <span className="moon" aria-hidden /> Algo salió mal
        </p>
        <h1 className="mt-2 text-step-3">No pudimos cargar esta página</h1>
        <p className="mt-3 text-muted">
          No es culpa tuya. Intenta de nuevo en un momento; si vuelve a pasar, escríbele a Secretaría y menciona
          este código.
        </p>
        {error.digest && (
          <p className="mt-3 inline-block rounded-pill bg-cloud px-3 py-1 text-xs font-bold text-navy tabular-nums">
            Código: {error.digest}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <PillButton onClick={reset}>Intentar de nuevo</PillButton>
          <PillButton href="/login" variant="outline">
            Ir al inicio
          </PillButton>
        </div>
      </div>
    </main>
  );
}

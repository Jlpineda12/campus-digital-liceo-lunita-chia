"use client";

import { CheckCircle2, ShieldCheck, UserCheck } from "lucide-react";
import { useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import { prefillRenewalAction } from "@/modules/matriculas/lookup-actions";
import type { RenewalPrefill } from "@/modules/matriculas/renewal-prefill";

/**
 * Precarga de RENOVACIÓN sin cuenta de acudiente. La familia escribe el
 * documento del estudiante y el del acudiente responsable; el servidor
 * (POST, con límite de intentos) devuelve solo el nombre enmascarado, el grado
 * actual y el sugerido. Los campos no tienen `name`: viven dentro del
 * formulario del asistente pero no se envían con la solicitud.
 */
export function RenewalPrefillPanel({
  prefill,
  onPrefill,
  onClear,
}: {
  prefill: RenewalPrefill | null;
  onPrefill: (prefill: RenewalPrefill) => void;
  onClear: () => void;
}) {
  const id = useId();
  const studentRef = useRef<HTMLInputElement>(null);
  const guardianRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    const studentDoc = studentRef.current?.value.replace(/\D/g, "") ?? "";
    const guardianDoc = guardianRef.current?.value.replace(/\D/g, "") ?? "";
    if (studentDoc.length < 5 || guardianDoc.length < 5) {
      setError("Escribe los dos documentos completos, solo números.");
      (studentDoc.length < 5 ? studentRef : guardianRef).current?.focus();
      return;
    }
    setError(null);
    const fd = new FormData();
    fd.set("studentDoc", studentDoc);
    fd.set("guardianDoc", guardianDoc);
    startTransition(async () => {
      const result = await prefillRenewalAction(fd);
      if (result.ok) onPrefill(result.prefill);
      else setError(result.message);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter precarga aquí; no debe avanzar de paso en el asistente.
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      submit();
    }
  }

  if (prefill) {
    return (
      <div role="status" className="grid gap-2 rounded-xl border border-green-solid/35 bg-green-l/45 p-4 text-sm">
        <p className="flex items-center gap-2 font-extrabold text-navy">
          <CheckCircle2 className="size-4 text-green-solid" aria-hidden />
          Encontramos a {prefill.studentLabel}
          {prefill.currentGradeName ? ` · hoy en ${prefill.currentGradeName}` : ""}
        </p>
        <p className="text-xs leading-relaxed text-ink-2">
          {prefill.suggestedNextGradeName
            ? `Dejamos seleccionado ${prefill.suggestedNextGradeName} para 2027 y los dos documentos ya escritos. `
            : "Dejamos los dos documentos ya escritos. "}
          Por protección de datos no mostramos nombres completos ni datos de contacto: escríbelos en los siguientes
          pasos para confirmarlos.
        </p>
        <div>
          <button type="button" onClick={onClear} className="text-xs font-bold text-cobalt underline-offset-2 hover:underline">
            Precargar otro estudiante
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3 rounded-xl border border-green-solid/35 bg-green-l/30 p-4">
      <div>
        <p className="flex items-center gap-2 text-sm font-extrabold text-navy">
          <UserCheck className="size-4 text-green-solid" aria-hidden /> ¿Ya estudia con nosotros? Precarga la renovación
        </p>
        <p className="mt-0.5 text-xs text-muted">
          Opcional. Con el documento del estudiante y el del acudiente responsable de pagos sugerimos el grado 2027.
          Si tienes varios hijos, precarga cada uno con su propio documento.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label htmlFor={`${id}-sd`} className="field-label">Documento del estudiante</label>
          <input
            id={`${id}-sd`}
            ref={studentRef}
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            placeholder="Sin puntos"
            onKeyDown={onKeyDown}
            aria-describedby={error ? `${id}-err` : undefined}
            className="input mt-1 min-h-11 bg-white text-sm tabular"
          />
        </div>
        <div>
          <label htmlFor={`${id}-gd`} className="field-label">Documento del acudiente</label>
          <input
            id={`${id}-gd`}
            ref={guardianRef}
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            placeholder="Sin puntos"
            onKeyDown={onKeyDown}
            aria-describedby={error ? `${id}-err` : undefined}
            className="input mt-1 min-h-11 bg-white text-sm tabular"
          />
        </div>
        <button
          type="button"
          onClick={submit}
          disabled={pending}
          className={pillButtonClass({ variant: "navy", size: "sm" })}
        >
          {pending ? "Buscando…" : "Precargar"}
        </button>
      </div>
      {error && (
        <p id={`${id}-err`} role="alert" className="text-xs font-semibold text-red-solid">
          {error}
        </p>
      )}
      <p className="flex items-center gap-1.5 text-[0.72rem] text-muted">
        <ShieldCheck className="size-3.5 text-cobalt" aria-hidden />
        Los documentos se envían cifrados y no quedan en la dirección de la página.
      </p>
    </div>
  );
}

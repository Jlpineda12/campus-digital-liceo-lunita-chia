"use client";

import { ArrowRight, Check, Copy, KeyRound, Landmark, Loader2, Lock, Smartphone, Upload, X } from "lucide-react";
import { useActionState, useEffect, useId, useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { formatCop, PAYMENT_CHANNEL_LABELS } from "@/modules/matriculas/catalog";
import type { FamilyChargeReport } from "@/modules/siga/cartera/collection-queries";
import { startChargeCheckoutAction, type CheckoutState } from "@/modules/siga/cartera/online-actions";
import { BRE_B_KEY_LABELS, type BreBKeyType, type FamilyPaymentOptions } from "@/modules/siga/cartera/payment-methods";
import { reportChargePaymentAction, type ReportActionState } from "@/modules/siga/cartera/report-actions";

type Method = "pse" | "breb" | "nequi" | "bank";

/** Campo de archivo con botón propio: se ve igual en iOS, Android, Windows y macOS. */
const FILE_INPUT_CLASS =
  "block w-full min-w-0 text-sm text-ink-2 file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-control file:border file:border-line-2 file:bg-cloud file:px-4 file:py-2 file:text-sm file:font-bold file:text-cobalt";

const REPORT_STATUS = {
  PENDING: { label: "En verificación", tone: "orange" },
  VERIFIED: { label: "Verificado y abonado", tone: "green" },
  REJECTED: { label: "No se pudo verificar", tone: "red" },
} as const;

/**
 * Copia al portapapeles. navigator.clipboard no existe fuera de HTTPS (por
 * ejemplo al probar desde el celular por la IP de la red) ni en navegadores
 * viejos: en ese caso usa el método clásico con una selección temporal.
 */
export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Sigue con el método clásico.
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, value.length);
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex w-full max-w-xl items-center justify-between gap-2 rounded-control border border-line bg-white px-3 py-2">
      <div className="min-w-0">
        <p className="text-[0.68rem] font-bold text-muted uppercase">{label}</p>
        <p className="font-mono text-sm font-bold break-all text-navy">{value}</p>
      </div>
      <button
        type="button"
        onClick={async () => {
          if (!(await copyText(value))) return;
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        }}
        className="grid size-10 shrink-0 place-items-center rounded-control border border-line-2 text-navy hover:bg-cloud"
      >
        {copied ? <Check className="size-4 text-green-solid" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        <span className="sr-only">Copiar {label}</span>
      </button>
    </div>
  );
}

/**
 * Distintivo «PSE» (texto, no el logotipo oficial de ACH Colombia): identifica
 * el medio de pago en botones y listas sin depender de imágenes externas.
 */
export function PseMark({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center rounded-full bg-white font-black tracking-tight text-[#0b4f9c] ring-1 ring-[#0b4f9c]/30 ${
        size === "sm" ? "size-5 text-[0.5rem]" : "size-7 text-[0.62rem]"
      }`}
    >
      PSE
    </span>
  );
}

function HiddenFields({ fields }: { fields: Record<string, string> }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}

/**
 * Pago de una cuota para la familia: PSE en línea (se abona solo) o llave
 * Bre-B / Nequi / transferencia (se reporta y Secretaría lo verifica).
 */
export function FamilyPayPanel({
  chargeId,
  concept,
  pendingCop,
  dueDate,
  reference,
  options,
  reports,
  today,
  onClose,
  checkoutAction = startChargeCheckoutAction,
  reportAction = reportChargePaymentAction,
  hiddenFields,
  onReported,
}: {
  chargeId: string;
  concept: string;
  pendingCop: number;
  dueDate: string;
  reference: string;
  options: FamilyPaymentOptions;
  reports: FamilyChargeReport[];
  today: string;
  onClose: () => void;
  /** Portal público: acciones que identifican con documentos en lugar de sesión. */
  checkoutAction?: (prev: CheckoutState, formData: FormData) => Promise<CheckoutState>;
  reportAction?: (prev: ReportActionState, formData: FormData) => Promise<ReportActionState>;
  /** Campos ocultos que viajan en el cuerpo del POST (nunca en la URL). */
  hiddenFields?: Record<string, string>;
  /** Se llama cuando un reporte queda registrado (p. ej. para recargar el estado de cuenta). */
  onReported?: () => void;
}) {
  const id = useId();
  const methods: Array<{ key: Method; label: string; icon: typeof KeyRound | null }> = [
    // PSE siempre se ofrece primero; si la pasarela aún no está conectada se explica.
    { key: "pse" as const, label: "PSE", icon: null },
    ...(options.breB ? [{ key: "breb" as const, label: "Llave Bre-B", icon: KeyRound }] : []),
    ...(options.nequi ? [{ key: "nequi" as const, label: "Nequi", icon: Smartphone }] : []),
    ...(options.bank ? [{ key: "bank" as const, label: "Transferencia", icon: Landmark }] : []),
  ];
  const [method, setMethod] = useState<Method | null>(methods[0]?.key ?? null);
  const [checkout, startCheckout, starting] = useActionState<CheckoutState, FormData>(checkoutAction, {
    status: "idle",
  });
  const [report, sendReport, reporting] = useActionState<ReportActionState, FormData>(reportAction, {
    status: "idle",
  });
  const pendingReport = reports.find((r) => r.status === "PENDING");

  useEffect(() => {
    if (checkout.status === "ready" && checkout.url) window.location.assign(checkout.url);
    if (checkout.status === "error" && checkout.message) emitToast({ title: "No pudimos abrir PSE", description: checkout.message, tone: "error" });
  }, [checkout]);
  useEffect(() => {
    if (report.status === "success" && report.message) {
      emitToast({ title: "Pago reportado", description: report.message, tone: "success" });
      onReported?.();
    }
    if (report.status === "error" && report.message) emitToast({ title: "No se envió el reporte", description: report.message, tone: "error" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo reacciona al resultado del reporte
  }, [report]);

  const defaultChannel = method === "nequi" ? "NEQUI" : method === "bank" ? "BANK_TRANSFER" : "BRE_B";

  return (
    <section className="grid gap-4 rounded-2xl border border-cobalt/25 bg-cloud/50 p-4 sm:p-5" aria-label={`Pagar ${concept}`}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-muted uppercase">Pagar {concept}</p>
          <p className="text-2xl font-black text-navy tabular">{formatCop(pendingCop)}</p>
          <p className="text-xs text-muted">Vence el {dueDate}</p>
        </div>
        <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-control text-muted hover:bg-white">
          <X className="size-4" aria-hidden />
          <span className="sr-only">Cerrar</span>
        </button>
      </header>

      {pendingReport && (
        <p className="rounded-control border border-orange-solid/30 bg-orange-l/50 px-3 py-2 text-xs text-ink-2">
          Ya reportaste un pago de {formatCop(pendingReport.amountCop)} ({PAYMENT_CHANNEL_LABELS[pendingReport.channel]},
          comprobante {pendingReport.referenceCode}). Secretaría lo está verificando: no necesitas pagar de nuevo.
        </p>
      )}

      {methods.length === 0 ? (
        <p className="text-sm text-muted">Tesorería aún no publica los medios de pago. Acércate a Secretaría.</p>
      ) : (
        <>
          <div role="tablist" aria-label="Medio de pago" className="flex flex-wrap gap-1.5">
            {methods.map((m) => (
              <button
                key={m.key}
                type="button"
                role="tab"
                aria-selected={method === m.key}
                onClick={() => setMethod(m.key)}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill px-3.5 py-2 text-sm font-bold ${
                  method === m.key ? "bg-navy text-white" : "bg-white text-navy hover:bg-bg-2"
                }`}
              >
                {m.icon ? <m.icon className="size-3.5" aria-hidden /> : <PseMark size="sm" />} {m.label}
              </button>
            ))}
          </div>

          {method === "pse" &&
            (options.pse ? (
              <form action={startCheckout} className="grid gap-3">
                <input type="hidden" name="chargeId" value={chargeId} />
                {hiddenFields && <HiddenFields fields={hiddenFields} />}
                <dl className="grid gap-1 rounded-control border border-line bg-white px-3 py-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-2">Concepto</dt>
                    <dd className="text-right font-bold text-navy">{concept}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-2">Referencia</dt>
                    <dd className="font-mono text-xs font-bold text-navy">{reference}</dd>
                  </div>
                  <div className="mt-1 flex justify-between gap-3 border-t border-line pt-2">
                    <dt className="font-bold text-navy">Total a pagar</dt>
                    <dd className="text-lg font-black text-navy tabular">{formatCop(pendingCop)}</dd>
                  </div>
                </dl>
                <button
                  type="submit"
                  disabled={starting}
                  className="inline-flex min-h-13 w-full items-center justify-center gap-3 rounded-control bg-[#0b4f9c] px-5 py-3 text-base font-extrabold text-white shadow-sm transition-colors hover:bg-[#093f7d] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#0b4f9c] disabled:opacity-70"
                >
                  {starting ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <PseMark />}
                  {starting ? "Conectando con tu banco…" : `Pagar ${formatCop(pendingCop)} con PSE`}
                  {!starting && <ArrowRight className="size-5" aria-hidden />}
                </button>
                <p className="flex items-start gap-1.5 text-xs text-ink-2">
                  <Lock className="mt-0.5 size-3.5 shrink-0 text-cobalt" aria-hidden />
                  Te llevaremos a la pasarela segura de Wompi (Bancolombia) para elegir tu banco. El colegio no ve ni guarda tus
                  datos bancarios, y el pago se abona solo cuando el banco lo aprueba.
                </p>
              </form>
            ) : (
              <div className="grid gap-2 rounded-control border border-line bg-white px-3 py-3">
                <button
                  type="button"
                  disabled
                  aria-describedby={`${id}-pse-off`}
                  className="inline-flex min-h-13 w-full cursor-not-allowed items-center justify-center gap-3 rounded-control bg-bg-2 px-5 py-3 text-base font-extrabold text-muted"
                >
                  <PseMark /> Pagar {formatCop(pendingCop)} con PSE
                </button>
                <p id={`${id}-pse-off`} className="text-xs text-ink-2">
                  El pago por PSE se habilita en cuanto Tesorería active la pasarela. Mientras tanto puedes pagar con Bre-B,
                  Nequi o transferencia y reportarlo aquí mismo.
                </p>
              </div>
            ))}
          {method === "breb" && options.breB && (
            <div className="grid gap-2">
              <p className="text-sm text-ink-2">
                Desde la app de tu banco o billetera elige «Enviar con llave» o Bre-B y escribe esta llave. El dinero llega
                al instante.
              </p>
              <CopyValue label={`Llave (${BRE_B_KEY_LABELS[options.breB.keyType as BreBKeyType] ?? "Bre-B"})`} value={options.breB.key} />
              <p className="text-xs text-muted">Titular: {options.breB.holder}. Verifica que tu app muestre este nombre antes de enviar.</p>
            </div>
          )}
          {method === "nequi" && options.nequi && (
            <div className="grid gap-2">
              <CopyValue label="Número Nequi" value={options.nequi.number} />
              <p className="text-xs text-muted">Titular: {options.nequi.holder}.</p>
            </div>
          )}
          {method === "bank" && options.bank && (
            <div className="grid gap-2 sm:grid-cols-2">
              <CopyValue label={`${options.bank.name} · ${options.bank.type}`} value={options.bank.number} />
              <CopyValue label="NIT del titular" value={options.bank.nit || "—"} />
              <p className="text-xs text-muted sm:col-span-2">Titular: {options.bank.holder}.</p>
            </div>
          )}

          {method && method !== "pse" && (
            <>
              <CopyValue label="Referencia para la descripción" value={reference} />
              {options.instructions && <p className="text-xs text-ink-2">{options.instructions}</p>}

              <form action={sendReport} className="grid gap-3 rounded-control border border-line bg-white p-3">
                <p className="flex items-center gap-1.5 text-sm font-extrabold text-navy">
                  <Upload className="size-4 text-cobalt" aria-hidden /> ¿Ya pagaste? Repórtalo aquí
                </p>
                <input type="hidden" name="chargeId" value={chargeId} />
                <input type="hidden" name="channel" value={defaultChannel} />
                {hiddenFields && <HiddenFields fields={hiddenFields} />}
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <label className="grid gap-1 text-xs font-bold text-muted" htmlFor={`${id}-amt`}>
                    Valor pagado
                    <input id={`${id}-amt`} name="amountCop" inputMode="numeric" required defaultValue={pendingCop} className="input min-h-10 text-sm font-bold tabular" />
                  </label>
                  <label className="grid gap-1 text-xs font-bold text-muted" htmlFor={`${id}-ref`}>
                    N.º de comprobante
                    <input id={`${id}-ref`} name="referenceCode" required minLength={4} maxLength={40} placeholder="Lo da tu banco" className="input min-h-10 text-sm" />
                  </label>
                  <label className="grid gap-1 text-xs font-bold text-muted" htmlFor={`${id}-date`}>
                    Fecha del pago
                    <input id={`${id}-date`} name="paidOn" type="date" required max={today} defaultValue={today} className="input min-h-10 text-sm" />
                  </label>
                </div>
                <label className="grid gap-1 text-xs font-bold text-muted" htmlFor={`${id}-file`}>
                  Comprobante (captura o PDF, máx. 5 MB)
                  <input id={`${id}-file`} name="receipt" type="file" required accept="image/png,image/jpeg,image/webp,application/pdf" className={FILE_INPUT_CLASS} />
                </label>
                <div>
                  <button type="submit" disabled={reporting || report.status === "success"} className={pillButtonClass({ variant: "navy", size: "sm" })}>
                    {reporting ? "Enviando…" : report.status === "success" ? "Reporte enviado" : "Enviar reporte"}
                  </button>
                </div>
              </form>
            </>
          )}
        </>
      )}

      {reports.length > 0 && (
        <ul className="grid gap-1.5 text-xs">
          {reports.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2">
              <Chip tone={REPORT_STATUS[r.status].tone}>{REPORT_STATUS[r.status].label}</Chip>
              <span className="text-ink-2">
                {formatCop(r.amountCop)} · {PAYMENT_CHANNEL_LABELS[r.channel]} · {r.referenceCode}
              </span>
              {r.status === "REJECTED" && r.reviewNote && <span className="text-red-solid">Motivo: {r.reviewNote}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

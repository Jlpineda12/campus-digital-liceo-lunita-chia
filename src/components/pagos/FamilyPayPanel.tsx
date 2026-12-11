"use client";

import { ArrowRight, CalendarRange, Check, Copy, KeyRound, Landmark, Loader2, Lock, MessageCircle, Smartphone, X } from "lucide-react";
import { useActionState, useEffect, useId, useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { schoolWhatsAppUrl } from "@/modules/core/school-contact";
import { formatCop, PAYMENT_CHANNEL_LABELS } from "@/modules/matriculas/catalog";
import type { FamilyChargeReport } from "@/modules/siga/cartera/collection-queries";
import { startChargeCheckoutAction, type CheckoutState } from "@/modules/siga/cartera/online-actions";
import { monthsLabel } from "@/modules/siga/cartera/multi-month-rules";
import { BRE_B_KEY_LABELS, type BreBKeyType, type FamilyPaymentOptions } from "@/modules/siga/cartera/payment-methods";
import { ReceiptFileField } from "./ReceiptFileField";
import { reportChargePaymentAction, type ReportActionState } from "@/modules/siga/cartera/report-actions";

type Method = "pse" | "breb" | "nequi" | "bank";

/** Una cuota que se puede sumar al pago (la primera es la que abrió la familia). */
export interface PayMonth {
  id: string;
  concept: string;
  pendingCop: number;
  dueDate: string;
}

/** «Pensión Febrero 2026» → «Febrero»; «Matrícula anual 2026» → «Matrícula». */
function shortMonth(concept: string): string {
  const m = concept.match(/Pensi[oó]n\s+(\p{L}+)/u);
  if (m) return m[1]!;
  return concept.startsWith("Matr") ? "Matrícula" : concept;
}

/** Un campo oculto por cuota: el servidor valida que sean meses seguidos y calcula el total. */
function ChargeIdFields({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id) => (
        <input key={id} type="hidden" name="chargeIds" value={id} />
      ))}
    </>
  );
}

/** Encabezado de paso numerado (pagar → reportar) para los medios manuales. */
function PayStep({ n, title, hint }: { n: 1 | 2; title: string; hint?: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-navy text-xs font-black text-white" aria-hidden>
        {n}
      </span>
      <div>
        <p className="text-sm font-extrabold text-navy">
          <span className="sr-only">Paso {n}: </span>
          {title}
        </p>
        {hint && <p className="text-xs text-ink-2">{hint}</p>}
      </div>
    </div>
  );
}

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
 *
 * Con `months` la familia puede adelantar los meses siguientes en un solo
 * pago: elige hasta qué mes paga y ve el total antes de pagar.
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
  months,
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
  /** Esta cuota y las siguientes que se pueden pagar juntas, en orden (la primera es esta). */
  months?: PayMonth[];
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
  // Abre en un medio que funcione hoy: PSE solo si la pasarela está activa; si no, el primer medio manual.
  const [method, setMethod] = useState<Method | null>(
    options.pse ? "pse" : (methods.find((m) => m.key !== "pse")?.key ?? methods[0]?.key ?? null),
  );
  const [checkout, startCheckout, starting] = useActionState<CheckoutState, FormData>(checkoutAction, {
    status: "idle",
  });
  const [report, sendReport, reporting] = useActionState<ReportActionState, FormData>(reportAction, {
    status: "idle",
  });
  const pendingReport = reports.find((r) => r.status === "PENDING");
  const run: PayMonth[] = months && months.length > 0 ? months : [{ id: chargeId, concept, pendingCop, dueDate }];
  const [count, setCount] = useState(1);
  const chosen = run.slice(0, count);
  const totalCop = chosen.reduce((sum, m) => sum + m.pendingCop, 0);
  const label = monthsLabel(chosen.map((m) => m.concept));
  const multi = chosen.length > 1;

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
    <section className="grid gap-4 rounded-2xl border border-cobalt/25 bg-cloud/50 p-4 sm:p-5" aria-label={`Pagar ${label}`}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-muted uppercase">Pagar {label}</p>
          <p className="text-2xl font-black text-navy tabular" aria-live="polite">
            {formatCop(totalCop)}
          </p>
          <p className="text-xs text-muted">
            {multi ? `${chosen.length} meses · el primero vence el ${dueDate}` : `Vence el ${dueDate}`}
          </p>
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

      {run.length > 1 && (
        <fieldset className="grid gap-2.5 rounded-control border border-line bg-white p-3">
          <legend className="flex items-center gap-1.5 px-1 text-sm font-extrabold text-navy">
            <CalendarRange className="size-4 text-cobalt" aria-hidden /> ¿Cuántos meses quieres pagar?
          </legend>
          <p className="text-xs text-ink-2">
            Puedes adelantar los meses siguientes en un solo pago. Toca hasta qué mes quieres pagar.
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {run.map((m, i) => {
              const on = i < count;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    // Tocar el último mes elegido lo quita; tocar otro elige hasta ese mes.
                    onClick={() => setCount(i > 0 && i === count - 1 ? i : i + 1)}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-bold ${
                      on ? "border-navy bg-navy text-white" : "border-line-2 bg-white text-navy hover:bg-cloud"
                    }`}
                  >
                    {on && <Check className="size-3.5" aria-hidden />}
                    {shortMonth(m.concept)}
                    <span className={`tabular ${on ? "text-white/80" : "text-muted"}`}>{formatCop(m.pendingCop)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm">
            <p className="text-ink-2" aria-live="polite">
              {count} {count === 1 ? "mes" : "meses"} · Total <strong className="text-navy tabular">{formatCop(totalCop)}</strong>
            </p>
            <div className="flex gap-1.5">
              {count > 1 && (
                <button type="button" onClick={() => setCount(1)} className="rounded-control px-2.5 py-1.5 text-xs font-bold text-muted hover:bg-cloud">
                  Solo este mes
                </button>
              )}
              {count < run.length && (
                <button
                  type="button"
                  onClick={() => setCount(run.length)}
                  className="rounded-control border border-cobalt/30 px-2.5 py-1.5 text-xs font-bold text-cobalt hover:bg-cloud"
                >
                  Pagar los {run.length} meses
                </button>
              )}
            </div>
          </div>
        </fieldset>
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
                {m.key === "pse" && !options.pse && (
                  <span
                    className={`rounded-pill px-1.5 py-0.5 text-[0.65rem] font-extrabold uppercase ${
                      method === m.key ? "bg-white/20 text-white" : "bg-bg-2 text-muted"
                    }`}
                  >
                    Pronto
                  </span>
                )}
              </button>
            ))}
          </div>

          {method === "pse" &&
            (options.pse ? (
              <form action={startCheckout} className="grid gap-3">
                <ChargeIdFields ids={chosen.map((m) => m.id)} />
                {hiddenFields && <HiddenFields fields={hiddenFields} />}
                <dl className="grid gap-1 rounded-control border border-line bg-white px-3 py-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-2">Concepto</dt>
                    <dd className="text-right font-bold text-navy">
                      {multi ? chosen.map((m) => shortMonth(m.concept)).join(", ") : concept}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-2">Referencia</dt>
                    <dd className="font-mono text-xs font-bold text-navy">{reference}</dd>
                  </div>
                  <div className="mt-1 flex justify-between gap-3 border-t border-line pt-2">
                    <dt className="font-bold text-navy">Total a pagar</dt>
                    <dd className="text-lg font-black text-navy tabular">{formatCop(totalCop)}</dd>
                  </div>
                </dl>
                <button
                  type="submit"
                  disabled={starting}
                  className="inline-flex min-h-13 w-full items-center justify-center gap-3 rounded-control bg-[#0b4f9c] px-5 py-3 text-base font-extrabold text-white shadow-sm transition-colors hover:bg-[#093f7d] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#0b4f9c] disabled:opacity-70"
                >
                  {starting ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <PseMark />}
                  {starting ? "Conectando con tu banco…" : `Pagar ${formatCop(totalCop)} con PSE`}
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
                  <PseMark /> Pagar {formatCop(totalCop)} con PSE
                </button>
                {options.breB || options.nequi || options.bank ? (
                  <p id={`${id}-pse-off`} className="text-xs text-ink-2">
                    El pago por PSE se habilita en cuanto Tesorería active la pasarela. Mientras tanto puedes pagar con
                    Bre-B, Nequi o transferencia y reportarlo aquí mismo.
                  </p>
                ) : (
                  // Sin medios publicados: indicar a quién pedir los datos oficiales (nunca dejar a la familia sin salida).
                  <div id={`${id}-pse-off`} className="grid gap-2 text-xs text-ink-2">
                    <p>
                      El pago en línea aún no está activo. Pide a Secretaría los datos oficiales de pago y, cuando pagues,
                      reporta la referencia aquí mismo. Paga solo a las cuentas que te dé el colegio.
                    </p>
                    <a
                      href={schoolWhatsAppUrl("Hola, quiero pagar la pensión y necesito los datos oficiales de pago.")}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={pillButtonClass({ variant: "navy", size: "sm", className: "justify-self-start" })}
                    >
                      <MessageCircle className="size-4" aria-hidden /> Pedir datos por WhatsApp
                    </a>
                  </div>
                )}
              </div>
            ))}
          {method && method !== "pse" && (
            <PayStep n={1} title={`Paga ${formatCop(totalCop)} desde tu app o banco`} />
          )}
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
              {multi && (
                <p className="text-xs text-ink-2">
                  Haz <strong>una sola transferencia por {formatCop(totalCop)}</strong> con esta referencia y repórtala abajo:
                  Secretaría abonará los {chosen.length} meses.
                </p>
              )}
              {options.instructions && <p className="text-xs text-ink-2">{options.instructions}</p>}

              <PayStep n={2} title="Cuando pagues, repórtalo aquí" hint="Secretaría lo verifica y la cuota aparece como pagada en este estado de cuenta." />
              <form action={sendReport} className="grid gap-3 rounded-control border border-line bg-white p-3">
                <ChargeIdFields ids={chosen.map((m) => m.id)} />
                <input type="hidden" name="channel" value={defaultChannel} />
                {hiddenFields && <HiddenFields fields={hiddenFields} />}
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <label className="grid gap-1 text-xs font-bold text-muted" htmlFor={`${id}-amt`}>
                    Valor pagado
                    <input
                      key={totalCop}
                      id={`${id}-amt`}
                      name="amountCop"
                      inputMode="numeric"
                      required
                      defaultValue={totalCop}
                      readOnly={multi}
                      aria-describedby={multi ? `${id}-amt-hint` : undefined}
                      className={`input min-h-10 text-sm font-bold tabular ${multi ? "bg-bg-2" : ""}`}
                    />
                    {multi && (
                      <span id={`${id}-amt-hint`} className="font-normal text-muted">
                        Total de los {chosen.length} meses.
                      </span>
                    )}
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
                <ReceiptFileField id={`${id}-file`} label="Comprobante" required />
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

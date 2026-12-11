"use client";

import { CreditCard, KeyRound, Landmark, Loader2, MessageCircle, Smartphone } from "lucide-react";
import { useActionState, useEffect } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { schoolWhatsAppUrl, SCHOOL_PHONE_DISPLAY } from "@/modules/core/school-contact";
import { formatCop } from "@/modules/matriculas/catalog";
import { startAdmissionCheckoutAction, type CheckoutState } from "@/modules/siga/cartera/online-actions";
import { BRE_B_KEY_LABELS, type BreBKeyType, type FamilyPaymentOptions } from "@/modules/siga/cartera/payment-methods";
import { CopyValue } from "./FamilyPayPanel";

/** Medios para pagar la matrícula desde el portal público (radicado + documento). */
export function AdmissionPayOptions({
  trackingCode,
  guardianDocNumber,
  amountCop,
  options,
}: {
  trackingCode: string;
  guardianDocNumber: string;
  amountCop: number;
  options: FamilyPaymentOptions;
}) {
  const [state, action, pending] = useActionState<CheckoutState, FormData>(startAdmissionCheckoutAction, { status: "idle" });
  useEffect(() => {
    if (state.status === "ready" && state.url) window.location.assign(state.url);
    if (state.status === "error" && state.message) emitToast({ title: "No pudimos abrir PSE", description: state.message, tone: "error" });
  }, [state]);

  const hasManual = options.breB || options.nequi || options.bank;
  // Sin medios publicados: decirle a la familia qué hacer, en vez de dejar solo el formulario de reporte.
  if (!options.pse && !hasManual) {
    return (
      <section className="grid gap-3 rounded-2xl border border-line bg-white p-6 shadow-xs">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-navy">
          <CreditCard className="size-4 text-cobalt" aria-hidden /> Paga tu matrícula · {formatCop(amountCop)}
        </h3>
        <p className="text-sm text-ink-2">
          Secretaría te comparte los datos oficiales de pago. Escríbenos con tu código{" "}
          <strong className="font-mono text-navy">{trackingCode}</strong> y, cuando pagues, reporta la referencia abajo.
        </p>
        <p className="text-xs text-muted">
          Por tu seguridad, paga solo a las cuentas que te dé el colegio por WhatsApp o al {SCHOOL_PHONE_DISPLAY}.
        </p>
        <a
          href={schoolWhatsAppUrl(`Hola, quiero pagar la matrícula. Mi código de radicado es ${trackingCode}.`)}
          target="_blank"
          rel="noopener noreferrer"
          className={pillButtonClass({ variant: "navy", size: "sm", className: "justify-self-start" })}
        >
          <MessageCircle className="size-4" aria-hidden /> Pedir datos por WhatsApp
        </a>
      </section>
    );
  }

  return (
    <section className="grid gap-4 rounded-2xl border border-line bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-navy">
          <span className="grid size-6 place-items-center rounded-full bg-navy text-xs font-black text-white" aria-hidden>
            1
          </span>
          <span className="sr-only">Paso 1: </span>
          Paga tu matrícula · {formatCop(amountCop)}
        </h3>
        <span className="text-xs text-muted">Referencia: <strong className="font-mono text-navy">{trackingCode}</strong></span>
      </div>

      {options.pse && (
        <form action={action} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cloud/70 p-4">
          <input type="hidden" name="trackingCode" value={trackingCode} />
          <input type="hidden" name="guardianDocNumber" value={guardianDocNumber} />
          <p className="text-sm text-ink-2">
            <strong className="text-navy">PSE en línea:</strong> se confirma solo, sin enviar comprobante.
          </p>
          <button type="submit" disabled={pending} className={pillButtonClass({ variant: "navy", size: "sm" })}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CreditCard className="size-4" aria-hidden />}
            Pagar con PSE
          </button>
        </form>
      )}

      {hasManual && (
        <div className="grid gap-3">
          <p className="text-sm text-ink-2">
            {options.pse ? "O transfiere" : "Transfiere"} desde tu app o banco y luego repórtalo en el paso 2. Escribe{" "}
            <strong>{trackingCode}</strong> en la descripción.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.breB && (
              <div className="grid gap-1">
                <p className="flex items-center gap-1 text-xs font-bold text-navy"><KeyRound className="size-3.5" aria-hidden /> Llave Bre-B</p>
                <CopyValue label={BRE_B_KEY_LABELS[options.breB.keyType as BreBKeyType] ?? "Llave"} value={options.breB.key} />
              </div>
            )}
            {options.nequi && (
              <div className="grid gap-1">
                <p className="flex items-center gap-1 text-xs font-bold text-navy"><Smartphone className="size-3.5" aria-hidden /> Nequi</p>
                <CopyValue label="Número" value={options.nequi.number} />
              </div>
            )}
            {options.bank && (
              <div className="grid gap-1">
                <p className="flex items-center gap-1 text-xs font-bold text-navy"><Landmark className="size-3.5" aria-hidden /> {options.bank.name}</p>
                <CopyValue label={`Cuenta ${options.bank.type}`} value={options.bank.number} />
              </div>
            )}
          </div>
          <p className="text-xs text-muted">
            Titular: {options.breB?.holder ?? options.nequi?.holder ?? options.bank?.holder}. Antes de enviar, verifica que tu
            app muestre este nombre.
          </p>
        </div>
      )}
    </section>
  );
}

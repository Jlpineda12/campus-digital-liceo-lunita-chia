"use client";

import { ShieldAlert } from "lucide-react";
import { useActionState, useEffect } from "react";
import { ConfirmIdentity } from "@/components/auth/SecondFactor";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { BRE_B_KEY_LABELS, BRE_B_KEY_TYPES } from "@/modules/siga/cartera/payment-methods";
import type { PaymentSettingsAdminView } from "@/modules/siga/cartera/payment-settings";
import { savePaymentSettingsAction, type SettingsActionState } from "@/modules/siga/cartera/settings-actions";

/**
 * Datos donde consignan las familias. Cambiarlos exige escribir CONFIRMAR y haber
 * confirmado la identidad hace poco (huella / Face ID o código al correo).
 */
export function PaymentSettingsForm({
  settings,
  confirm,
}: {
  settings: PaymentSettingsAdminView;
  /** Si falta «Confirma que eres tú»: con qué puede confirmar. */
  confirm: { hasPasskey: boolean; hasTotp: boolean; maskedEmail: string | null } | null;
}) {
  const [state, action, pending] = useActionState<SettingsActionState, FormData>(savePaymentSettingsAction, {
    status: "idle",
  });
  useEffect(() => {
    if (state.status === "success" && state.message) emitToast({ title: "Guardado", description: state.message, tone: "success" });
    if (state.status === "error" && state.message) emitToast({ title: "No se guardó", description: state.message, tone: "error" });
  }, [state]);

  return (
    <>
    {confirm && (
      <div className="max-w-4xl">
        <ConfirmIdentity
          {...confirm}
          description="Cambiar las cuentas donde pagan las familias es delicado. Confirma que eres tú antes de guardar (vale 10 minutos)."
        />
      </div>
    )}
    <form action={action} className="grid max-w-4xl gap-6">
      <section className="card grid gap-4 bg-white">
        <header>
          <h2 className="text-base font-extrabold text-navy">Llave Bre-B del colegio</h2>
          <p className="text-xs text-muted">
            Las familias pagan desde la app de cualquier banco o billetera, al instante. La llave la registra el banco del
            colegio a nombre de la institución.
          </p>
        </header>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          <label className="grid gap-1 text-xs font-bold text-muted">
            Tipo de llave
            <select name="breBKeyType" defaultValue={settings.breBKeyType} className="input min-h-11 text-sm">
              <option value="">Sin llave</option>
              {BRE_B_KEY_TYPES.map((t) => (
                <option key={t} value={t}>{BRE_B_KEY_LABELS[t]}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-bold text-muted">
            Llave
            <input name="breBKey" defaultValue={settings.breBKey} placeholder="Ej. @liceolunita" autoComplete="off" className="input min-h-11 font-mono text-sm" />
          </label>
        </div>
      </section>

      <section className="card grid gap-4 bg-white">
        <h2 className="text-base font-extrabold text-navy">Nequi y cuenta bancaria</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-bold text-muted">
            Número Nequi del colegio
            <input name="nequiNumber" defaultValue={settings.nequiNumber} inputMode="numeric" placeholder="3XX XXX XXXX" className="input min-h-11 text-sm tabular" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-muted">
            Banco
            <input name="bankName" defaultValue={settings.bankName} placeholder="Ej. Bancolombia" className="input min-h-11 text-sm" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-muted">
            Tipo de cuenta
            <select name="bankAccountType" defaultValue={settings.bankAccountType} className="input min-h-11 text-sm">
              <option value="">—</option>
              <option value="Ahorros">Ahorros</option>
              <option value="Corriente">Corriente</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-bold text-muted">
            Número de cuenta
            <input name="bankAccountNumber" defaultValue={settings.bankAccountNumber} inputMode="numeric" className="input min-h-11 text-sm tabular" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-muted">
            Titular (razón social)
            <input name="accountHolder" defaultValue={settings.accountHolder} placeholder="Liceo Lunita de Chía" className="input min-h-11 text-sm" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-muted">
            NIT
            <input name="holderNit" defaultValue={settings.holderNit} placeholder="900123456-7" className="input min-h-11 text-sm tabular" />
          </label>
        </div>
      </section>

      <section className="card grid gap-4 bg-white">
        <h2 className="text-base font-extrabold text-navy">Pensiones</h2>
        <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <label className="grid gap-1 text-xs font-bold text-muted">
            Día de vencimiento
            <input name="tuitionDueDay" type="number" min={1} max={28} defaultValue={settings.tuitionDueDay} className="input min-h-11 text-sm tabular" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-muted">
            Instrucciones para las familias (opcional)
            <textarea name="instructions" rows={2} maxLength={400} defaultValue={settings.instructions} className="input text-sm font-normal" placeholder="Ej. Escribe la referencia de pago en la descripción de la transferencia." />
          </label>
        </div>
      </section>

      <section className="card grid gap-3 border-orange-solid/40 bg-orange-l/30">
        <p className="flex items-start gap-2 text-sm text-ink-2">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-orange-solid" aria-hidden />
          <span>
            <strong className="text-navy">Cambio sensible.</strong> Si estos datos se alteran, el dinero de las familias
            llegaría a otra cuenta. El cambio queda en la bitácora con tu nombre, la hora, tu IP y los valores anteriores.
            Verifica cada número con el certificado bancario antes de guardar.
          </span>
        </p>
        <label className="grid max-w-xs gap-1 text-xs font-bold text-muted">
          Escribe CONFIRMAR para guardar
          <input name="confirm" required autoComplete="off" className="input min-h-11 text-sm uppercase" />
        </label>
        <div>
          <button type="submit" disabled={pending || confirm !== null} className={pillButtonClass({ variant: "navy" })}>
            {pending ? "Guardando…" : "Guardar medios de pago"}
          </button>
          {confirm && <p className="mt-2 text-xs text-muted">Primero confirma que eres tú (arriba).</p>}
        </div>
      </section>
    </form>
    </>
  );
}

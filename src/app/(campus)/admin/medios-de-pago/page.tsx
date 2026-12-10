import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PaymentSettingsForm } from "@/components/pagos/PaymentSettingsForm";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { confirmationPending, getFactorSummary } from "@/modules/core/auth/second-factor";
import { getPaymentSettings, getPseStatus } from "@/modules/siga/cartera/payment-settings";

export const metadata: Metadata = { title: "Medios de pago · Tesorería" };
export const dynamic = "force-dynamic";

export default async function MediosDePagoPage() {
  const actor = await requireSession();
  if (!can(actor.role, "billing.manage")) redirect("/dashboard");
  const settings = await getPaymentSettings();
  const pse = getPseStatus();
  const [pendingConfirm, factors] = await Promise.all([confirmationPending(actor), getFactorSummary(actor.id)]);
  const confirm = pendingConfirm
    ? { hasPasskey: factors.passkeys > 0, hasTotp: factors.totp, maskedEmail: factors.maskedEmail }
    : null;

  return (
    <div className="grid max-w-4xl gap-6">
      <header>
        <p className="kicker">Finanzas · Configuración</p>
        <h1 className="mt-1 text-step-3">Medios de pago</h1>
        <p className="mt-1 text-sm text-muted">
          Lo que configures aquí es lo que ven las familias al pagar matrícula y pensiones. PSE en línea:{" "}
          <strong className={pse.enabled ? "text-green-solid" : "text-orange-solid"}>
            {pse.enabled ? (pse.sandbox ? "activo (modo pruebas)" : "activo") : "no configurado"}
          </strong>
          .
        </p>
      </header>
      {/* La clave re-monta el formulario tras guardar para mostrar los valores vigentes. */}
      <PaymentSettingsForm key={settings.updatedAt?.toISOString() ?? "nuevo"} settings={settings} confirm={confirm} />
    </div>
  );
}

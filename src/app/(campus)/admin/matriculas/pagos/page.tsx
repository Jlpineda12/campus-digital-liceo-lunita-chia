import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdmissionPaymentsBoard } from "@/components/matriculas/AdmissionPaymentsBoard";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { PaymentControlPanel } from "@/components/pagos/PaymentControlPanel";
import { getAdmissionFinanceBoard } from "@/modules/matriculas/finance-queries";
import {
  getOnlinePaymentsLog,
  getPaymentAuditTrail,
  getPendingChargeReports,
} from "@/modules/siga/cartera/collection-queries";
import { appBaseUrl, getPaymentSettings, getPseStatus } from "@/modules/siga/cartera/payment-settings";

export const metadata: Metadata = { title: "Pagos de matrícula · Secretaría" };
/** Datos financieros: nunca en caché estática. */
export const dynamic = "force-dynamic";

const TARGET_YEAR = 2027;

/**
 * Seguimiento del pago de matrículas y pensiones conectado al formulario
 * público `/matriculas` (EXCLUSIVO Secretaría / Rectoría: `billing.manage`).
 */
export default async function PagosMatriculaPage() {
  const actor = await requireSession();
  if (!can(actor.role, "billing.manage")) redirect("/dashboard");

  const [board, chargeReports, online, audit, settings] = await Promise.all([
    getAdmissionFinanceBoard(TARGET_YEAR),
    getPendingChargeReports(),
    getOnlinePaymentsLog(),
    getPaymentAuditTrail(),
    getPaymentSettings(),
  ]);
  const base = appBaseUrl();

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="kicker">Tesorería · Matrículas {TARGET_YEAR}</p>
          <h1 className="mt-1 text-step-3">Pagos de matrícula y pensiones</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Verifica los pagos que reportan las familias en el portal, sigue el recaudo de cada solicitud y el plan de
            pensiones de quienes ya están matriculados.
          </p>
        </div>
        <Link
          href="/matriculas"
          target="_blank"
          className="inline-flex items-center gap-1.5 rounded-control border border-line-2 bg-white px-3.5 py-2 text-xs font-bold text-navy no-underline hover:bg-cloud"
        >
          Ver portal de familias <ExternalLink className="size-3.5" aria-hidden />
        </Link>
      </header>

      <AdmissionPaymentsBoard
        board={board}
        yearLabel={String(TARGET_YEAR)}
        chargeReports={chargeReports}
        anomalies={online.filter((o) => o.anomaly).length}
        controlPanel={
          <PaymentControlPanel
            pse={getPseStatus()}
            webhookUrl={base ? `${base}/api/pagos/wompi` : null}
            settings={settings}
            online={online}
            audit={audit}
          />
        }
      />
    </div>
  );
}

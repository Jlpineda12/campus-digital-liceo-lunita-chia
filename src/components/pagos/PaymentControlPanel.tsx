import { AlertTriangle, CheckCircle2, CreditCard, History, KeyRound, Settings2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Chip } from "@/components/ui/Chip";
import { formatCop } from "@/modules/matriculas/catalog";
import type { OnlinePaymentRow, PaymentAuditEntry } from "@/modules/siga/cartera/collection-queries";
import { BRE_B_KEY_LABELS, type BreBKeyType } from "@/modules/siga/cartera/payment-methods";
import type { PaymentSettingsAdminView } from "@/modules/siga/cartera/payment-settings";

const fmt = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

const ACTION_META: Record<PaymentAuditEntry["action"], { label: string; tone: "green" | "orange" | "red" | "sky" | "purple" }> = {
  BILLING_PAYMENT_RECORDED: { label: "Pago registrado en ventanilla", tone: "green" },
  BILLING_DISCOUNT_APPLIED: { label: "Descuento / beca aplicado", tone: "purple" },
  BILLING_CHARGE_CREATED: { label: "Cobros generados", tone: "sky" },
  BILLING_EXPORTED: { label: "Cartera exportada", tone: "sky" },
  ADMISSION_PAYMENT_VERIFIED: { label: "Pago de matrícula verificado", tone: "green" },
  ADMISSION_PAYMENT_REJECTED: { label: "Soporte de matrícula rechazado", tone: "red" },
  PAYMENT_REPORT_SUBMITTED: { label: "Familia reportó un pago", tone: "sky" },
  PAYMENT_REPORT_VERIFIED: { label: "Reporte verificado y abonado", tone: "green" },
  PAYMENT_REPORT_REJECTED: { label: "Reporte rechazado", tone: "red" },
  PAYMENT_SETTINGS_UPDATED: { label: "Cambio de medios de pago", tone: "orange" },
  ONLINE_PAYMENT_STARTED: { label: "Pago en línea iniciado", tone: "sky" },
  ONLINE_PAYMENT_APPROVED: { label: "PSE aprobado y abonado", tone: "green" },
  ONLINE_PAYMENT_FAILED: { label: "Pago en línea no completado", tone: "orange" },
  ONLINE_PAYMENT_ANOMALY: { label: "Pago en línea con anomalía", tone: "red" },
  PAZ_Y_SALVO_ISSUED: { label: "Paz y Salvo emitido", tone: "purple" },
};

const ONLINE_STATUS: Record<OnlinePaymentRow["status"], { label: string; tone: "green" | "orange" | "red" | "sky" }> = {
  PENDING: { label: "En proceso", tone: "sky" },
  APPROVED: { label: "Aprobado", tone: "green" },
  DECLINED: { label: "Rechazado", tone: "orange" },
  VOIDED: { label: "Anulado", tone: "orange" },
  ERROR: { label: "Error", tone: "red" },
};

function detail(e: PaymentAuditEntry): string {
  const a = e.after ?? {};
  const parts: string[] = [];
  const money = (k: string) => (typeof a[k] === "number" ? formatCop(a[k] as number) : null);
  const amount = money("amountCop") ?? money("receivedCop");
  if (amount) parts.push(amount);
  for (const k of ["receipt", "receiptNumber", "reference", "referenceCode", "channel", "method", "anomaly", "note"]) {
    if (typeof a[k] === "string" && a[k]) parts.push(String(a[k]));
  }
  if (e.action === "PAYMENT_SETTINGS_UPDATED") parts.push("ver antes/después en la base de auditoría");
  return parts.join(" · ");
}

/**
 * Control de Tesorería: estado de la pasarela, pagos en línea (con anomalías
 * resaltadas), medios de pago vigentes y bitácora inmutable de movimientos.
 */
export function PaymentControlPanel({
  pse,
  webhookUrl,
  settings,
  online,
  audit,
}: {
  pse: { enabled: boolean; sandbox: boolean };
  webhookUrl: string | null;
  settings: PaymentSettingsAdminView;
  online: OnlinePaymentRow[];
  audit: PaymentAuditEntry[];
}) {
  const anomalies = online.filter((o) => o.anomaly);
  return (
    <div className="grid gap-6">
      {anomalies.length > 0 && (
        <section className="card grid gap-2 border-red-solid/40 bg-red-l/40">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-red-solid">
            <AlertTriangle className="size-4" aria-hidden /> {anomalies.length} pago(s) en línea requieren revisión manual
          </h2>
          <ul className="grid gap-1 text-xs text-ink-2">
            {anomalies.map((o) => (
              <li key={o.id}>
                <span className="font-mono font-bold">{o.reference}</span> · {formatCop(o.amountCop)} · {o.anomaly}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            No se abonaron automáticamente. Revisa en el panel de Wompi y registra el abono o la devolución en Cartera.
          </p>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card grid content-start gap-3 bg-white">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-navy">
            <CreditCard className="size-4 text-cobalt" aria-hidden /> Pasarela PSE (Wompi)
          </h2>
          {pse.enabled ? (
            <p className="flex items-center gap-2 text-sm font-bold text-green-solid">
              <CheckCircle2 className="size-4" aria-hidden /> Activa {pse.sandbox && <Chip tone="orange">Modo pruebas</Chip>}
            </p>
          ) : (
            <p className="text-sm text-muted">
              No configurada. Las familias ven solo llave Bre-B, Nequi y transferencia.
            </p>
          )}
          <ul className="grid gap-1 text-xs text-ink-2">
            <li>• Las llaves van en variables del servidor: WOMPI_PUBLIC_KEY, WOMPI_PRIVATE_KEY, WOMPI_INTEGRITY_SECRET y WOMPI_EVENTS_SECRET. Nunca se guardan en la base de datos.</li>
            <li>
              • URL de eventos para el panel de Wompi:{" "}
              <code className="rounded bg-bg-2 px-1 font-mono [overflow-wrap:anywhere]">{webhookUrl ?? "configura APP_URL"}</code>
            </li>
            <li>• Cada pago se abona solo si la firma del evento es válida y el monto y la referencia coinciden.</li>
          </ul>
        </section>

        <section className="card grid content-start gap-3 bg-white">
          <div className="flex items-start justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-navy">
              <KeyRound className="size-4 text-cobalt" aria-hidden /> Medios de pago publicados
            </h2>
            <Link href="/admin/medios-de-pago" className="inline-flex items-center gap-1 text-xs font-bold text-cobalt">
              <Settings2 className="size-3.5" aria-hidden /> Configurar
            </Link>
          </div>
          <dl className="grid gap-1 text-xs">
            <Row label="Llave Bre-B" value={settings.breBKey ? `${settings.breBKey} (${BRE_B_KEY_LABELS[settings.breBKeyType as BreBKeyType] ?? "—"})` : "Sin configurar"} />
            <Row label="Nequi" value={settings.nequiNumber || "Sin configurar"} />
            <Row label="Cuenta" value={settings.bankAccountNumber ? `${settings.bankName} ${settings.bankAccountType} ${settings.bankAccountNumber}` : "Sin configurar"} />
            <Row label="Titular" value={settings.accountHolder || "—"} />
            <Row label="Vence pensión" value={`Día ${settings.tuitionDueDay} de cada mes`} />
          </dl>
          <p className="text-[0.72rem] text-muted">
            {settings.updatedByName
              ? `Último cambio: ${settings.updatedByName}${settings.updatedAt ? ` · ${fmt.format(settings.updatedAt)}` : ""}`
              : "Aún no se ha configurado."}
          </p>
        </section>
      </div>

      <section className="card overflow-hidden bg-white p-0">
        <h2 className="flex items-center gap-2 border-b border-line px-5 py-3 text-sm font-extrabold text-navy">
          <ShieldCheck className="size-4 text-cobalt" aria-hidden /> Pagos en línea recientes
        </h2>
        {online.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">Aún no hay pagos en línea.</p>
        ) : (
          <div className="table-stack-host overflow-x-auto">
            <table className="table-stack w-full text-left text-xs">
              <thead className="bg-bg-2 text-muted">
                <tr>
                  <th className="px-4 py-2">Fecha</th>
                  <th className="px-4 py-2">Referencia</th>
                  <th className="px-4 py-2">Concepto</th>
                  <th className="px-4 py-2">Medio</th>
                  <th className="px-4 py-2 text-right">Valor</th>
                  <th className="px-4 py-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {online.map((o) => (
                  <tr key={o.id} className={o.anomaly ? "bg-red-l/30" : undefined}>
                    <td data-label="Fecha" className="px-4 py-2 whitespace-nowrap">{fmt.format(o.createdAt)}</td>
                    <td data-label="Referencia" className="px-4 py-2 font-mono [overflow-wrap:anywhere]">{o.reference}</td>
                    <td data-label="Concepto" data-stack="full" className="px-4 py-2">{o.target}</td>
                    <td data-label="Medio" className="px-4 py-2">{o.method ?? "—"}</td>
                    <td data-label="Valor" className="px-4 py-2 text-right font-bold tabular">{formatCop(o.amountCop)}</td>
                    <td data-label="Estado" className="px-4 py-2">
                      <Chip tone={o.anomaly ? "red" : ONLINE_STATUS[o.status].tone}>
                        {o.anomaly ? "Revisar" : o.applied ? "Abonado" : ONLINE_STATUS[o.status].label}
                      </Chip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden bg-white p-0">
        <h2 className="flex items-center gap-2 border-b border-line px-5 py-3 text-sm font-extrabold text-navy">
          <History className="size-4 text-cobalt" aria-hidden /> Bitácora de movimientos (inmutable)
        </h2>
        {audit.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">Sin movimientos todavía.</p>
        ) : (
          <ol className="divide-y divide-line">
            {audit.map((e) => {
              const meta = ACTION_META[e.action];
              return (
                <li key={e.id} className="grid gap-1 px-5 py-2.5 text-xs sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:items-center sm:gap-3">
                  <span className="text-muted tabular">{fmt.format(e.createdAt)}</span>
                  <span className="min-w-0">
                    <Chip tone={meta.tone}>{meta.label}</Chip>{" "}
                    <span className="break-words text-ink-2">{detail(e)}</span>
                  </span>
                  <span className="text-muted">
                    {e.actorName}
                    {e.ipAddress ? ` · ${e.ipAddress}` : ""}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 font-semibold text-navy [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

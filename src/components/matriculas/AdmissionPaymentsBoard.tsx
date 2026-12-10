"use client";

import {
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  HandCoins,
  Inbox,
  Percent,
  Receipt,
  Search,
  TrendingUp,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import { ChargeReportCard } from "@/components/pagos/ChargeReportCard";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { PAYMENT_CHANNELS } from "@/modules/pagos/channels";
import {
  ADMISSION_STATUS_META,
  BILLING_STATUS_META,
  formatCop,
  PAYMENT_CHANNEL_LABELS,
} from "@/modules/matriculas/catalog";
import { daysUntil, EARLY_BIRD_DEADLINE_2027 } from "@/modules/matriculas/discount-policy";
import type { AdmissionFinanceBoard, AdmissionFinanceRow, FinanceChargeCell } from "@/modules/matriculas/finance-queries";
import { reviewAdmissionPaymentAction, type PaymentReviewState } from "@/modules/matriculas/payment-actions";
import { PAYMENT_STAGE_META, type PaymentStage } from "@/modules/matriculas/payment-tracking";
import { recordPaymentAction, type CarteraActionState } from "@/modules/siga/cartera/actions";
import { BILLING_MONTH_COLUMNS, sanitizeExcelCell } from "@/modules/siga/cartera/calculator";
import type { ChargeReportRow } from "@/modules/siga/cartera/collection-queries";
import { stableDateTimeFormat } from "@/components/ui/stable-date-format";

type Tab = "verify" | "all" | "plan" | "control";

const dateFmt = stableDateTimeFormat("es-CO", { day: "numeric", month: "short", timeZone: "America/Bogota" });
const dateTimeFmt = stableDateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

function useToastOnResult(state: { status: string; message?: string }, okTitle: string) {
  useEffect(() => {
    if (state.status === "success" && state.message) emitToast({ title: okTitle, description: state.message, tone: "success" });
    if (state.status === "error" && state.message) emitToast({ title: "No se pudo guardar", description: state.message, tone: "error" });
  }, [state, okTitle]);
}

/**
 * Seguimiento financiero de matrículas para Secretaría/Rectoría: indicadores
 * de recaudo, verificación de soportes reportados en el portal, estado de pago
 * de cada solicitud y plan de pensiones mes a mes de las matrículas formalizadas.
 */
export function AdmissionPaymentsBoard({
  board,
  yearLabel,
  chargeReports,
  controlPanel,
  anomalies,
}: {
  board: AdmissionFinanceBoard;
  yearLabel: string;
  /** Pagos de pensión reportados por las familias (llave, Nequi, transferencia). */
  chargeReports: ChargeReportRow[];
  /** Panel de control (pasarela PSE + bitácora), renderizado en el servidor. */
  controlPanel: ReactNode;
  anomalies: number;
}) {
  const { rows, summary, ledger, today } = board;
  const toVerify = rows.filter((r) => r.stage === "REPORTED" && r.status !== "REJECTED");
  const enrolled = rows.filter((r) => r.charges.length > 0);
  const verifyCount = toVerify.length + chargeReports.length;
  const [tab, setTab] = useState<Tab>(verifyCount > 0 ? "verify" : "all");
  const [stageFilter, setStageFilter] = useState<PaymentStage | "ALL">("ALL");
  const [onlyEarlyBird, setOnlyEarlyBird] = useState(false);

  const daysLeft = daysUntil(today);
  const earlyBirdPending = rows.filter(
    (r) => r.status !== "REJECTED" && r.earlyBirdStatus === "ELIGIBLE" && r.stage !== "VERIFIED" && r.stage !== "REPORTED",
  );

  const tabs: Array<{ key: Tab; label: string; count: number }> = [
    { key: "verify", label: "Por verificar", count: verifyCount },
    { key: "all", label: "Solicitudes", count: rows.length },
    { key: "plan", label: "Plan de pensiones", count: enrolled.length },
    { key: "control", label: "Control y bitácora", count: anomalies },
  ];

  return (
    <div className="grid gap-6">
      {/* Indicadores */}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon={<TrendingUp aria-hidden />}
          label="Matrícula recaudada"
          value={formatCop(summary.collectedEnrollmentCop)}
          hint={`de ${formatCop(summary.expectedEnrollmentCop)} esperados`}
          progress={summary.collectedPercent}
        />
        <Kpi
          icon={<Inbox aria-hidden />}
          label="Pagos por verificar"
          value={String(verifyCount)}
          hint={
            verifyCount
              ? `${toVerify.length} de matrícula · ${chargeReports.length} de pensiones`
              : "Todo al día"
          }
          tone={verifyCount ? "urgent" : "ok"}
          onClick={verifyCount ? () => setTab("verify") : undefined}
        />
        <Kpi
          icon={<HandCoins aria-hidden />}
          label={`Pensión mensual ${yearLabel}`}
          value={formatCop(summary.projectedMonthlyCop)}
          hint="familias con pago verificado o matriculadas"
        />
        <Kpi
          icon={<Percent aria-hidden />}
          label="Descuentos otorgados"
          value={formatCop(summary.discountsCop)}
          hint="pronto pago + hermanos (10 meses)"
        />
      </ul>

      {/* Pronto pago */}
      {daysLeft >= 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-navy/10 bg-navy px-5 py-3.5 text-white">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <CalendarClock className="size-5 text-yellow" aria-hidden />
            Pronto pago hasta el {dateFmt.format(new Date(`${EARLY_BIRD_DEADLINE_2027}T12:00:00Z`))} ·{" "}
            {daysLeft === 0 ? "¡hoy es el último día!" : `quedan ${daysLeft} días`}
            {earlyBirdPending.length > 0 && (
              <span className="text-white/80">
                · {earlyBirdPending.length} {earlyBirdPending.length === 1 ? "familia elegible aún no paga" : "familias elegibles aún no pagan"}
              </span>
            )}
          </p>
          {earlyBirdPending.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setTab("all");
                setStageFilter("ALL");
                setOnlyEarlyBird(true);
              }}
              className="rounded-pill bg-yellow px-3.5 py-1.5 text-xs font-black text-navy"
            >
              Ver a quiénes recordar
            </button>
          )}
        </div>
      )}

      {/* Pestañas */}
      <div role="tablist" aria-label="Secciones de pagos" className="tab-strip flex gap-1.5 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px inline-flex items-center gap-2 border-b-[3px] px-3.5 py-2.5 text-sm font-extrabold transition-colors ${
              tab === t.key ? "border-cobalt text-navy" : "border-transparent text-muted hover:text-navy"
            }`}
          >
            {t.label}
            <span
              className={`rounded-pill px-2 py-0.5 text-[0.7rem] tabular ${
                (t.key === "verify" || t.key === "control") && t.count > 0 ? "bg-yellow text-navy" : "bg-bg-2 text-muted"
              }`}
            >
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {tab === "verify" && <VerifyQueue rows={toVerify} chargeReports={chargeReports} />}
      {tab === "all" && (
        <AllApplications
          rows={rows}
          stageFilter={stageFilter}
          setStageFilter={setStageFilter}
          onlyEarlyBird={onlyEarlyBird}
          setOnlyEarlyBird={setOnlyEarlyBird}
        />
      )}
      {tab === "plan" && <TuitionPlan rows={enrolled} ledger={ledger} />}
      {tab === "control" && controlPanel}
    </div>
  );
}

function Kpi({
  icon,
  label,
  value,
  hint,
  progress,
  tone,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
  progress?: number;
  tone?: "urgent" | "ok";
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-xs font-bold tracking-wide text-muted uppercase [&>svg]:size-4 [&>svg]:text-cobalt">
        {icon}
        {label}
      </span>
      <span className={`text-2xl font-black tabular ${tone === "urgent" ? "text-orange-solid" : "text-navy"}`}>{value}</span>
      <span className="text-xs text-muted">{hint}</span>
      {progress !== undefined && (
        <span className="mt-1 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <span
            className={`block h-full rounded-full ${progress >= 100 ? "bg-green-solid" : "bg-cobalt"}`}
            style={{ width: `${Math.min(100, progress)}%` }}
          />
        </span>
      )}
    </>
  );
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className="card grid h-full w-full gap-1 bg-white text-left hover:border-orange-solid/40">
          {body}
        </button>
      ) : (
        <div className="card grid h-full gap-1 bg-white">{body}</div>
      )}
    </li>
  );
}

/* --------------------------- Por verificar --------------------------- */

function VerifyQueue({ rows, chargeReports }: { rows: AdmissionFinanceRow[]; chargeReports: ChargeReportRow[] }) {
  if (rows.length === 0 && chargeReports.length === 0) {
    return (
      <p className="card flex items-center justify-center gap-2 bg-white py-10 text-sm font-bold text-green-solid">
        <CheckCircle2 className="size-5" aria-hidden /> No hay pagos por verificar.
      </p>
    );
  }
  return (
    <div className="grid gap-6">
      <p className="rounded-control bg-cloud/75 px-4 py-3 text-xs text-ink-2">
        <strong className="text-navy">Cómo verificar:</strong> abre el extracto del banco o de la llave Bre-B y busca el
        pago por comprobante, fecha y monto. Confirma solo lo que veas en el extracto: al confirmar, el abono queda en
        cartera con recibo y en la bitácora con tu nombre. Los pagos por PSE no aparecen aquí: se confirman solos.
      </p>
      {rows.length > 0 && (
        <section className="grid gap-3">
          <h2 className="text-sm font-extrabold tracking-wide text-muted uppercase">Matrículas ({rows.length})</h2>
          <ul className="grid gap-4">
            {rows.map((r) => (
              <VerifyCard key={r.id} row={r} />
            ))}
          </ul>
        </section>
      )}
      {chargeReports.length > 0 && (
        <section className="grid gap-3">
          <h2 className="text-sm font-extrabold tracking-wide text-muted uppercase">
            Pensiones y cuotas ({chargeReports.length})
          </h2>
          <ul className="grid gap-4">
            {chargeReports.map((r) => (
              <ChargeReportCard key={r.id} row={r} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function VerifyCard({ row }: { row: AdmissionFinanceRow }) {
  const [state, action, pending] = useActionState<PaymentReviewState, FormData>(reviewAdmissionPaymentAction, {
    status: "idle",
  });
  const [rejecting, setRejecting] = useState(false);
  useToastOnResult(state, "Pago revisado");

  return (
    <li className="card grid gap-4 bg-white lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
      <div className="grid gap-1">
        <p className="font-mono text-xs font-extrabold text-cobalt">{row.trackingCode}</p>
        <p className="font-extrabold text-navy">{row.studentName}</p>
        <p className="text-xs text-muted">
          {row.gradeName} · {row.applicationType === "NEW" ? "Familia nueva" : "Renovación"}
        </p>
        <p className="mt-1 text-xs text-ink-2">
          {row.guardianName} · <a href={`tel:${row.guardianPhone}`} className="font-semibold text-cobalt">{row.guardianPhone}</a>
        </p>
      </div>

      <dl className="grid gap-1.5 rounded-control bg-bg-2/70 p-3 text-xs">
        <Pair label="Medio" value={row.paymentChannel ? PAYMENT_CHANNEL_LABELS[row.paymentChannel] : "—"} />
        <Pair label="Referencia" value={row.paymentReference ?? "—"} mono />
        <Pair label="Reportado" value={row.paymentReportedAt ? dateTimeFmt.format(row.paymentReportedAt) : "—"} />
        <Pair
          label="Valor esperado"
          value={
            <span className="font-black text-navy tabular">
              {formatCop(row.estimatedEnrollmentCop)}
              {row.enrollmentDiscountCop > 0 && (
                <span className="ml-1 font-semibold text-green-solid">(−{formatCop(row.enrollmentDiscountCop)} pronto pago)</span>
              )}
            </span>
          }
        />
        {row.hasPaymentReceipt ? (
          <a
            href={`/api/matriculas/documentos?tipo=pago&id=${row.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 font-bold text-cobalt"
          >
            <Receipt className="size-3.5" aria-hidden /> Ver comprobante <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : (
          <p className="mt-1 font-semibold text-orange-solid">Sin archivo adjunto: confirma con el extracto.</p>
        )}
      </dl>

      <form action={action} className="grid gap-2">
        <input type="hidden" name="applicationId" value={row.id} />
        <label className="grid gap-1 text-xs font-bold text-muted">
          Monto recibido (según extracto)
          <input
            name="amountCop"
            inputMode="numeric"
            defaultValue={row.estimatedEnrollmentCop}
            className="input min-h-10 text-sm font-bold tabular"
          />
        </label>
        {rejecting && (
          <label className="grid gap-1 text-xs font-bold text-muted">
            ¿Qué debe corregir la familia?
            <textarea
              name="note"
              required
              minLength={5}
              rows={2}
              placeholder="Ej. La referencia no aparece en el extracto de Nequi."
              className="input text-sm font-normal"
            />
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          {rejecting ? (
            <>
              <button type="submit" name="decision" value="REJECT" disabled={pending} className="inline-flex items-center gap-1 rounded-control bg-red-solid px-3 py-2 text-xs font-bold text-white">
                <XCircle className="size-3.5" aria-hidden /> Enviar rechazo
              </button>
              <button type="button" onClick={() => setRejecting(false)} className="rounded-control px-3 py-2 text-xs font-bold text-muted">
                Cancelar
              </button>
            </>
          ) : (
            <>
              <button type="submit" name="decision" value="VERIFY" disabled={pending} className="inline-flex items-center gap-1 rounded-control bg-green-solid px-3 py-2 text-xs font-bold text-white">
                <CheckCircle2 className="size-3.5" aria-hidden /> {pending ? "Guardando…" : "Confirmar pago"}
              </button>
              <button type="button" onClick={() => setRejecting(true)} className="inline-flex items-center gap-1 rounded-control border border-line-2 px-3 py-2 text-xs font-bold text-red-solid hover:bg-red-l/50">
                <XCircle className="size-3.5" aria-hidden /> Rechazar soporte
              </button>
            </>
          )}
        </div>
      </form>
    </li>
  );
}

function Pair({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-muted">{label}</dt>
      <dd className={`font-semibold text-navy ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

/* --------------------------- Solicitudes --------------------------- */

const STAGE_FILTERS: Array<PaymentStage | "ALL"> = ["ALL", "NO_REPORT", "REPORTED", "REJECTED", "VERIFIED"];

function AllApplications({
  rows,
  stageFilter,
  setStageFilter,
  onlyEarlyBird,
  setOnlyEarlyBird,
}: {
  rows: AdmissionFinanceRow[];
  stageFilter: PaymentStage | "ALL";
  setStageFilter: (s: PaymentStage | "ALL") => void;
  onlyEarlyBird: boolean;
  setOnlyEarlyBird: (v: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (stageFilter === "ALL" || r.stage === stageFilter) &&
      (!onlyEarlyBird || (r.earlyBirdStatus === "ELIGIBLE" && r.stage !== "VERIFIED" && r.stage !== "REPORTED")) &&
      (!q || `${r.trackingCode} ${r.studentName} ${r.guardianName} ${r.gradeName}`.toLowerCase().includes(q)),
  );

  function exportCsv() {
    const header = ["Radicado", "Estudiante", "Grado", "Acudiente", "Teléfono", "Correo", "Matrícula", "Pensión mensual", "Estado de pago", "Referencia", "Proceso"];
    const lines = visible.map((r) =>
      [
        r.trackingCode,
        r.studentName,
        r.gradeName,
        r.guardianName,
        r.guardianPhone,
        r.guardianEmail,
        String(r.estimatedEnrollmentCop),
        String(r.estimatedMonthlyCop),
        PAYMENT_STAGE_META[r.stage].label,
        r.paymentReference ?? "",
        ADMISSION_STATUS_META[r.status].label,
      ]
        .map((v) => `"${sanitizeExcelCell(v).replace(/"/g, '""')}"`)
        .join(";"),
    );
    const blob = new Blob([`﻿${[header.join(";"), ...lines].join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pagos-matricula.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[14rem] flex-1">
          <span className="sr-only">Buscar solicitud</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Radicado, estudiante, acudiente o grado…"
            className="input min-h-10 pl-9 text-sm"
          />
        </label>
        <button type="button" onClick={exportCsv} className={pillButtonClass({ variant: "outline", size: "sm" })}>
          <Download aria-hidden /> Exportar CSV
        </button>
      </div>
      <div role="group" aria-label="Filtrar por estado de pago" className="flex flex-wrap gap-1.5">
        {STAGE_FILTERS.map((s) => {
          const count = s === "ALL" ? rows.length : rows.filter((r) => r.stage === s).length;
          const active = stageFilter === s && !onlyEarlyBird;
          return (
            <button
              key={s}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setStageFilter(s);
                setOnlyEarlyBird(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1 text-xs font-bold ${
                active ? "border-navy bg-navy text-white" : "border-line bg-white text-navy hover:bg-cloud"
              }`}
            >
              {s === "ALL" ? "Todas" : PAYMENT_STAGE_META[s].label}
              <span className={active ? "text-yellow" : "text-muted"}>{count}</span>
            </button>
          );
        })}
        {onlyEarlyBird && (
          <button
            type="button"
            onClick={() => setOnlyEarlyBird(false)}
            className="inline-flex items-center gap-1.5 rounded-pill border border-navy bg-navy px-3 py-1 text-xs font-bold text-white"
          >
            Pronto pago sin pagar ✕
          </button>
        )}
      </div>

      <div className="card table-stack-host overflow-x-auto bg-white p-0">
        <table className="table-stack w-full text-sm">
          <caption className="sr-only">Solicitudes de matrícula y su estado de pago</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted uppercase">
              <th scope="col" className="px-4 py-2.5 font-bold">Solicitud</th>
              <th scope="col" className="px-3 py-2.5 font-bold">Acudiente</th>
              <th scope="col" className="px-3 py-2.5 text-right font-bold">Matrícula</th>
              <th scope="col" className="px-3 py-2.5 text-right font-bold">Pensión / mes</th>
              <th scope="col" className="px-3 py-2.5 font-bold">Pago</th>
              <th scope="col" className="px-4 py-2.5 font-bold">Proceso</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.map((r) => (
              <tr key={r.id} className="align-top">
                <td data-stack="full" className="px-4 py-3">
                  <p className="font-mono text-[0.7rem] font-extrabold text-cobalt">{r.trackingCode}</p>
                  <p className="font-bold text-navy">{r.studentName}</p>
                  <p className="text-xs text-muted">
                    {r.gradeName}
                    {r.groupName ? ` · Grupo ${r.groupName}` : ""} · {dateFmt.format(r.createdAt)}
                  </p>
                </td>
                <td data-label="Acudiente" data-stack="full" className="px-3 py-3 text-xs">
                  <p className="font-semibold text-navy">{r.guardianName}</p>
                  <a href={`tel:${r.guardianPhone}`} className="inline-block py-1 text-cobalt">{r.guardianPhone}</a>
                </td>
                <td data-label="Matrícula" className="px-3 py-3 text-right tabular">
                  <p className="font-black text-navy">{formatCop(r.estimatedEnrollmentCop)}</p>
                  {r.enrollmentDiscountCop > 0 && (
                    <p className="text-[0.7rem] font-semibold text-green-solid">Pronto pago −{formatCop(r.enrollmentDiscountCop)}</p>
                  )}
                </td>
                <td data-label="Pensión / mes" className="px-3 py-3 text-right tabular">
                  <p className="font-bold text-navy">{formatCop(r.estimatedMonthlyCop)}</p>
                  {r.monthlyDiscountCop > 0 && (
                    <p className="text-[0.7rem] font-semibold text-green-solid">Hermanos −{formatCop(r.monthlyDiscountCop)}</p>
                  )}
                  {r.siblingClaimStatus === "PENDING_REVIEW" && (
                    <p className="text-[0.7rem] font-semibold text-orange-solid">Hermanos por revisar</p>
                  )}
                </td>
                <td data-label="Pago" className="px-3 py-3">
                  <Chip tone={PAYMENT_STAGE_META[r.stage].tone}>{PAYMENT_STAGE_META[r.stage].label}</Chip>
                  {r.stage === "VERIFIED" && (
                    <p className="mt-1 text-[0.7rem] text-muted">
                      {formatCop(r.paymentAmountCop ?? r.estimatedEnrollmentCop)}
                      {r.paymentVerifiedAt ? ` · ${dateFmt.format(r.paymentVerifiedAt)}` : ""}
                      {r.paymentVerifiedByName ? ` · ${r.paymentVerifiedByName}` : ""}
                    </p>
                  )}
                  {r.stage === "REJECTED" && r.paymentReviewNote && (
                    <p className="mt-1 max-w-[14rem] text-[0.7rem] text-red-solid">{r.paymentReviewNote}</p>
                  )}
                  {r.stage === "REPORTED" && r.paymentChannel && (
                    <p className="mt-1 text-[0.7rem] text-muted">
                      {PAYMENT_CHANNEL_LABELS[r.paymentChannel]} · {r.paymentReference}
                    </p>
                  )}
                </td>
                <td data-label="Proceso" className="px-4 py-3">
                  <Chip tone={ADMISSION_STATUS_META[r.status].tone}>{ADMISSION_STATUS_META[r.status].label}</Chip>
                  <Link href="/admin/matriculas" className="mt-1 block py-1 text-xs font-bold text-cobalt">
                    Abrir expediente →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && <p className="py-8 text-center text-sm text-muted">No hay solicitudes con este filtro.</p>}
      </div>
    </div>
  );
}

/* --------------------------- Plan de pensiones --------------------------- */

const CELL_TONE: Record<FinanceChargeCell["status"], string> = {
  PAID: "bg-green-l text-green-solid",
  PARTIAL: "bg-yellow-l text-navy",
  PENDING: "bg-bg-2 text-muted",
  OVERDUE: "bg-red-l text-red-solid",
  WAIVED: "bg-sky-l text-sky-solid",
};

function TuitionPlan({
  rows,
  ledger,
}: {
  rows: AdmissionFinanceRow[];
  ledger: AdmissionFinanceBoard["ledger"];
}) {
  const [selected, setSelected] = useState<{ row: AdmissionFinanceRow; cell: FinanceChargeCell } | null>(null);

  if (rows.length === 0) {
    return (
      <p className="card bg-white py-10 text-center text-sm text-muted">
        Aún no hay matrículas formalizadas. Al formalizar una solicitud se crean aquí su matrícula y sus 10 pensiones.
      </p>
    );
  }

  return (
    <div className="grid gap-4">
      <ul className="grid gap-3 sm:grid-cols-4">
        {[
          { label: "Facturado", value: ledger.netCop, tone: "text-navy" },
          { label: "Pagado", value: ledger.paidCop, tone: "text-green-solid" },
          { label: "Por cobrar", value: ledger.pendingCop, tone: "text-navy" },
          { label: "Vencido", value: ledger.overdueCop, tone: "text-red-solid" },
        ].map((k) => (
          <li key={k.label} className="card grid gap-0.5 bg-white py-3">
            <span className="text-xs font-bold text-muted uppercase">{k.label}</span>
            <span className={`text-lg font-black tabular ${k.tone}`}>{formatCop(k.value)}</span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2 text-[0.7rem] font-bold">
        {(["PAID", "PARTIAL", "PENDING", "OVERDUE"] as const).map((s) => (
          <span key={s} className={`rounded-pill px-2.5 py-1 ${CELL_TONE[s]}`}>
            {BILLING_STATUS_META[s].label}
          </span>
        ))}
        <span className="text-muted">· Toca un mes pendiente para registrar un pago.</span>
      </div>

      <div className="card overflow-x-auto bg-white p-0">
        <table className="w-full min-w-[60rem] text-xs">
          <caption className="sr-only">Plan de matrícula y pensiones por estudiante</caption>
          <thead>
            <tr className="border-b border-line text-muted uppercase">
              <th scope="col" className="sticky left-0 bg-white px-4 py-2.5 text-left font-bold">Estudiante</th>
              {BILLING_MONTH_COLUMNS.map((m) => (
                <th key={m.month} scope="col" className="px-1.5 py-2.5 font-bold">{m.shortLabel}</th>
              ))}
              <th scope="col" className="px-3 py-2.5 text-right font-bold">Saldo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => {
              const balance = r.charges.reduce((s, c) => s + c.pendingCop, 0);
              return (
                <tr key={r.id}>
                  <th scope="row" className="sticky left-0 bg-white px-4 py-2.5 text-left">
                    <p className="font-bold text-navy">{r.studentName}</p>
                    <p className="font-normal text-muted">{r.groupName ? `Grupo ${r.groupName}` : r.gradeName}</p>
                  </th>
                  {BILLING_MONTH_COLUMNS.map((m) => {
                    const cell = r.charges.find((c) => c.billingMonth === m.month);
                    if (!cell) return <td key={m.month} className="px-1.5 py-2.5 text-center text-muted">—</td>;
                    const payable = cell.pendingCop > 0 && cell.status !== "WAIVED";
                    const isSel = selected?.cell.chargeId === cell.chargeId;
                    return (
                      <td key={m.month} className="px-1 py-2">
                        <button
                          type="button"
                          disabled={!payable}
                          onClick={() => setSelected(isSel ? null : { row: r, cell })}
                          title={`${cell.concept}: ${BILLING_STATUS_META[cell.status].label} · saldo ${formatCop(cell.pendingCop)} · vence ${cell.dueDate}`}
                          className={`w-full rounded-md px-1 py-1.5 text-center font-bold tabular ${CELL_TONE[cell.status]} ${
                            isSel ? "ring-2 ring-cobalt" : ""
                          } ${payable ? "cursor-pointer hover:brightness-95" : "cursor-default"}`}
                        >
                          {cell.status === "PAID" ? "✓" : `${Math.round(cell.pendingCop / 1000)}k`}
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-3 py-2.5 text-right font-black text-navy tabular">{formatCop(balance)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selected && (
        <RecordPaymentPanel key={selected.cell.chargeId} row={selected.row} cell={selected.cell} onDone={() => setSelected(null)} />
      )}
    </div>
  );
}

function RecordPaymentPanel({
  row,
  cell,
  onDone,
}: {
  row: AdmissionFinanceRow;
  cell: FinanceChargeCell;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState<CarteraActionState, FormData>(recordPaymentAction, { status: "idle" });
  useToastOnResult(state, "Pago registrado");
  useEffect(() => {
    if (state.status === "success") onDone();
  }, [state, onDone]);

  return (
    <form action={action} className="card grid gap-3 border-cobalt/30 bg-cloud/50 sm:grid-cols-3 sm:items-end xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto] sm:[&>div:first-of-type]:col-span-3 xl:[&>div:first-of-type]:col-span-1">
      <input type="hidden" name="chargeId" value={cell.chargeId} />
      <div>
        <p className="text-xs font-bold text-muted uppercase">Registrar pago</p>
        <p className="font-extrabold text-navy">{row.studentName}</p>
        <p className="text-xs text-muted">
          {cell.concept} · saldo {formatCop(cell.pendingCop)}
        </p>
      </div>
      <label className="grid gap-1 text-xs font-bold text-muted">
        Monto
        <input name="amountCop" inputMode="numeric" defaultValue={cell.pendingCop} className="input min-h-10 text-sm font-bold tabular" />
      </label>
      <label className="grid gap-1 text-xs font-bold text-muted">
        Medio
        <select name="channel" defaultValue="NEQUI" className="input min-h-10 text-sm">
          {PAYMENT_CHANNELS.map((c) => (
            <option key={c} value={c}>{PAYMENT_CHANNEL_LABELS[c]}</option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-xs font-bold text-muted">
        Referencia
        <input name="referenceCode" required minLength={2} className="input min-h-10 text-sm" />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={pillButtonClass({ variant: "navy", size: "sm" })}>
          {pending ? "Guardando…" : "Registrar"}
        </button>
        <button type="button" onClick={onDone} className="rounded-control px-3 text-xs font-bold text-muted">
          Cerrar
        </button>
      </div>
    </form>
  );
}

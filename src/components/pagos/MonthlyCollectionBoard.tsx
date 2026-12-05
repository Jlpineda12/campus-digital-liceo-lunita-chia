"use client";

import { AlertCircle, CheckCircle2, Copy, Download, Inbox, MessageCircle, Search, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { copyText } from "./FamilyPayPanel";
import { PAYMENT_CHANNELS } from "@/modules/pagos/channels";
import { BILLING_STATUS_META, formatCop, PAYMENT_CHANNEL_LABELS } from "@/modules/matriculas/catalog";
import { recordPaymentAction, type CarteraActionState } from "@/modules/siga/cartera/actions";
import { BILLING_MONTH_COLUMNS, sanitizeExcelCell } from "@/modules/siga/cartera/calculator";
import type { CollectionRow, MonthlyCollection } from "@/modules/siga/cartera/collection-queries";
import { buildPaymentReminder, type FamilyPaymentOptions } from "@/modules/siga/cartera/payment-methods";

type Filter = "ALL" | "PENDING" | "OVERDUE" | "PAID" | "REPORTED";

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "ALL", label: "Todos" },
  { key: "PENDING", label: "Por pagar" },
  { key: "OVERDUE", label: "Vencidas" },
  { key: "REPORTED", label: "Con reporte por verificar" },
  { key: "PAID", label: "Pagadas" },
];

function matches(r: CollectionRow, f: Filter): boolean {
  if (f === "ALL") return true;
  if (f === "PAID") return r.pendingCop === 0;
  if (f === "OVERDUE") return r.status === "OVERDUE";
  if (f === "REPORTED") return r.pendingReports > 0;
  return r.pendingCop > 0;
}

/**
 * Cobro mensual de pensiones: quién pagó, quién no, recordatorios listos para
 * WhatsApp y registro de pagos en ventanilla. Un mes a la vez para no abrumar.
 */
export function MonthlyCollectionBoard({
  data,
  options,
  portalUrl,
}: {
  data: MonthlyCollection;
  options: FamilyPaymentOptions;
  portalUrl: string;
}) {
  const { rows, summary, month, years } = data;
  const selectedYear = years.find((y) => y.id === data.yearId);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [paying, setPaying] = useState<CollectionRow | null>(null);
  const q = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      matches(r, filter) &&
      (!q || `${r.studentName} ${r.guardianName} ${r.groupName} ${r.reference}`.toLowerCase().includes(q)),
  );
  const pct = summary.expectedCop > 0 ? Math.round((summary.collectedCop / summary.expectedCop) * 100) : 0;

  function reminderFor(r: CollectionRow) {
    return buildPaymentReminder({
      guardianFirstName: r.guardianFirstName || "familia",
      studentFirstName: r.studentFirstName,
      concept: r.concept,
      pendingCop: r.pendingCop,
      dueDate: r.dueDate,
      overdue: r.status === "OVERDUE",
      reference: r.reference,
      options,
      portalUrl,
    });
  }

  async function copyReminder(r: CollectionRow) {
    if (!(await copyText(reminderFor(r)))) {
      emitToast({ title: "No se pudo copiar", description: "Tu navegador no permite copiar aquí. Usa el botón de WhatsApp.", tone: "error" });
      return;
    }
    emitToast({ title: "Recordatorio copiado", description: `Listo para enviar a ${r.guardianName}.`, tone: "success" });
  }

  function exportCsv() {
    const header = ["Estudiante", "Grupo", "Responsable", "Teléfono", "Concepto", "Valor", "Pagado", "Saldo", "Vence", "Estado", "Referencia"];
    const lines = visible.map((r) =>
      [
        r.studentName,
        r.groupName,
        r.guardianName,
        r.guardianPhone ?? "",
        r.concept,
        String(r.netCop),
        String(r.paidCop),
        String(r.pendingCop),
        r.dueDate,
        BILLING_STATUS_META[r.status].label,
        r.reference,
      ]
        .map((v) => {
          const safe = sanitizeExcelCell(v);
          return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(";"),
    );
    const blob = new Blob([`﻿${[header.join(";"), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cobro_${selectedYear?.year ?? ""}_${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid gap-5">
      {/* Año y mes */}
      <nav aria-label="Mes de cobro" className="grid gap-2">
        {years.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {years.map((y) => (
              <Link
                key={y.id}
                href={`?anio=${y.year}&mes=${month}`}
                aria-current={y.id === data.yearId ? "page" : undefined}
                className={`rounded-pill px-3 py-1 text-xs font-bold no-underline ${
                  y.id === data.yearId ? "bg-navy text-white" : "bg-bg-2 text-navy hover:bg-cloud"
                }`}
              >
                {y.name}
              </Link>
            ))}
          </div>
        )}
        <div className="tab-strip flex gap-1.5 overflow-x-auto pb-1">
          {BILLING_MONTH_COLUMNS.map((m) => (
            <Link
              key={m.month}
              href={`?anio=${selectedYear?.year ?? ""}&mes=${m.month}`}
              aria-current={m.month === month ? "page" : undefined}
              className={`shrink-0 rounded-control border px-3 py-1.5 text-xs font-extrabold no-underline ${
                m.month === month ? "border-cobalt bg-cobalt text-white" : "border-line-2 bg-white text-navy hover:bg-cloud"
              }`}
            >
              {m.month === 0 ? "Matrícula" : m.label}
            </Link>
          ))}
        </div>
      </nav>

      {rows.length === 0 ? (
        <p className="card py-10 text-center text-sm text-muted">
          No hay cobros generados para este mes. Genera la cartera del año en Cartera o formaliza matrículas.
        </p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Kpi icon={<TrendingUp className="size-5" aria-hidden />} label="Recaudado" value={formatCop(summary.collectedCop)} hint={`${pct}% de ${formatCop(summary.expectedCop)}`} />
            <Kpi icon={<Wallet className="size-5" aria-hidden />} label="Por recaudar" value={formatCop(summary.pendingCop)} hint={`${summary.total - summary.paidCount} de ${summary.total} familias`} />
            <Kpi icon={<AlertCircle className="size-5" aria-hidden />} label="Vencido" value={formatCop(summary.overdueCop)} hint="saldo con fecha límite pasada" urgent={summary.overdueCop > 0} />
            <Kpi icon={<CheckCircle2 className="size-5" aria-hidden />} label="Al día" value={`${summary.paidCount}`} hint="familias con la cuota saldada" />
          </ul>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => {
                const n = rows.filter((r) => matches(r, f.key)).length;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFilter(f.key)}
                    aria-pressed={filter === f.key}
                    className={`rounded-pill px-3 py-1 text-xs font-bold ${filter === f.key ? "bg-navy text-white" : "bg-bg-2 text-navy hover:bg-cloud"}`}
                  >
                    {f.label} <span className="tabular opacity-70">{n}</span>
                  </button>
                );
              })}
            </div>
            <label className="relative ml-auto min-w-0 flex-[1_1_14rem] sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <span className="sr-only">Buscar</span>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Estudiante, acudiente, grupo o referencia" className="input min-h-10 pl-9 text-sm" />
            </label>
            <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1 rounded-control border border-line-2 bg-white px-3 py-2 text-xs font-bold text-navy hover:bg-cloud">
              <Download className="size-3.5" aria-hidden /> Exportar
            </button>
          </div>

          {paying && <RegisterPayment key={paying.chargeId} row={paying} onDone={() => setPaying(null)} />}

          <div className="card overflow-hidden bg-white p-0">
            <div className="table-stack-host overflow-x-auto">
              <table className="table-stack w-full text-left text-sm">
                <thead className="bg-bg-2 text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5">Estudiante</th>
                    <th className="px-4 py-2.5">Responsable financiero</th>
                    <th className="px-4 py-2.5 text-right">Saldo</th>
                    <th className="px-4 py-2.5">Estado</th>
                    <th className="px-4 py-2.5">Referencia</th>
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map((r) => {
                    const meta = BILLING_STATUS_META[r.status];
                    const phone = (r.guardianPhone ?? "").replace(/\D/g, "");
                    const wa = phone.length === 10 ? `https://wa.me/57${phone}?text=${encodeURIComponent(reminderFor(r))}` : null;
                    return (
                      <tr key={r.chargeId}>
                        <td data-stack="full" className="px-4 py-2.5">
                          <p className="font-bold text-navy">{r.studentName}</p>
                          <p className="text-xs text-muted">Grupo {r.groupName} · vence {r.dueDate}</p>
                        </td>
                        <td data-label="Responsable" className="px-4 py-2.5 text-xs">
                          <p className="font-semibold text-navy">{r.guardianName}</p>
                          <p className="text-muted">{r.guardianPhone ?? "sin teléfono"}</p>
                        </td>
                        <td data-label="Saldo" className="px-4 py-2.5 text-right">
                          <p className="font-black text-navy tabular">{r.pendingCop > 0 ? formatCop(r.pendingCop) : "—"}</p>
                          <p className="text-xs text-muted tabular">de {formatCop(r.netCop)}</p>
                        </td>
                        <td data-label="Estado" className="px-4 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            <Chip tone={meta.tone}>{meta.label}</Chip>
                            {r.pendingReports > 0 && (
                              <Link href="/admin/matriculas/pagos" className="no-underline">
                                <Chip tone="orange">
                                  <Inbox className="size-3" aria-hidden /> Reporte
                                </Chip>
                              </Link>
                            )}
                          </div>
                        </td>
                        <td data-label="Referencia" className="px-4 py-2.5 font-mono text-xs break-all">{r.reference}</td>
                        <td data-stack="full hide-empty actions" className="px-4 py-2.5">
                          {r.pendingCop > 0 && (
                            <div className="flex justify-end gap-1">
                              <button type="button" onClick={() => copyReminder(r)} title="Copiar recordatorio" className="grid size-9 place-items-center rounded-control border border-line-2 text-navy hover:bg-cloud">
                                <Copy className="size-3.5" aria-hidden />
                                <span className="sr-only">Copiar recordatorio para {r.guardianName}</span>
                              </button>
                              {wa && (
                                <a href={wa} target="_blank" rel="noopener noreferrer" title="Enviar por WhatsApp" className="grid size-9 place-items-center rounded-control border border-line-2 text-green-solid hover:bg-green-l/50">
                                  <MessageCircle className="size-3.5" aria-hidden />
                                  <span className="sr-only">Enviar recordatorio por WhatsApp a {r.guardianName}</span>
                                </a>
                              )}
                              <button type="button" onClick={() => setPaying(r)} className="min-h-9 rounded-control bg-navy px-3 text-xs font-bold whitespace-nowrap text-white">
                                Registrar pago
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {visible.length === 0 && <p className="px-5 py-6 text-center text-sm text-muted">Nadie coincide con el filtro.</p>}
          </div>
          <p className="text-xs text-muted">
            Los recordatorios solo informan y ofrecen los medios de pago: por norma del Ministerio, la falta de pago no
            puede usarse para excluir al estudiante de clases ni evaluaciones.
          </p>
        </>
      )}
    </div>
  );
}

function Kpi({ icon, label, value, hint, urgent }: { icon: React.ReactNode; label: string; value: string; hint: string; urgent?: boolean }) {
  return (
    <li className={`card grid gap-1 bg-white ${urgent ? "border-red-solid/35" : ""}`}>
      <p className={`flex items-center gap-1.5 text-xs font-bold uppercase ${urgent ? "text-red-solid" : "text-muted"}`}>
        {icon} {label}
      </p>
      <p className="text-xl font-black text-navy tabular">{value}</p>
      <p className="text-xs text-muted">{hint}</p>
    </li>
  );
}

function RegisterPayment({ row, onDone }: { row: CollectionRow; onDone: () => void }) {
  const [state, action, pending] = useActionState<CarteraActionState, FormData>(recordPaymentAction, { status: "idle" });
  const formRef = useRef<HTMLFormElement>(null);
  // En móvil el formulario aparece arriba de la lista: lo trae a la vista.
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  useEffect(() => {
    if (state.status === "success" && state.message) {
      emitToast({ title: "Pago registrado", description: state.message, tone: "success" });
      onDone();
    }
    if (state.status === "error" && state.message) emitToast({ title: "No se registró", description: state.message, tone: "error" });
  }, [state, onDone]);

  return (
    <form ref={formRef} action={action} className="card grid scroll-mt-24 gap-3 border-cobalt/30 bg-cloud/50 sm:grid-cols-3 sm:items-end xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto] sm:[&>div:first-of-type]:col-span-3 xl:[&>div:first-of-type]:col-span-1">
      <input type="hidden" name="chargeId" value={row.chargeId} />
      <div>
        <p className="text-xs font-bold text-muted uppercase">Pago en ventanilla o verificado en extracto</p>
        <p className="font-extrabold text-navy">{row.studentName}</p>
        <p className="text-xs text-muted">{row.concept} · saldo {formatCop(row.pendingCop)}</p>
      </div>
      <label className="grid gap-1 text-xs font-bold text-muted">
        Monto
        <input name="amountCop" inputMode="numeric" defaultValue={row.pendingCop} className="input min-h-10 text-sm font-bold tabular" />
      </label>
      <label className="grid gap-1 text-xs font-bold text-muted">
        Medio
        <select name="channel" defaultValue="CASH_OFFICE" className="input min-h-10 text-sm">
          {PAYMENT_CHANNELS.filter((c) => c !== "PSE" && c !== "CARD").map((c) => (
            <option key={c} value={c}>{PAYMENT_CHANNEL_LABELS[c]}</option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-xs font-bold text-muted">
        Comprobante
        <input name="referenceCode" required minLength={2} defaultValue="" placeholder="N.º de comprobante" className="input min-h-10 text-sm" />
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

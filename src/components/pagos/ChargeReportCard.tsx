"use client";

import { AlertTriangle, CheckCircle2, ExternalLink, Receipt, XCircle } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { emitToast } from "@/components/ui/ToastViewport";
import { formatCop, PAYMENT_CHANNEL_LABELS } from "@/modules/matriculas/catalog";
import type { ChargeReportRow } from "@/modules/siga/cartera/collection-queries";
import { reviewChargeReportAction, type ReportActionState } from "@/modules/siga/cartera/report-actions";

const dateTimeFmt = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  // 24 h: el servidor y el navegador escriben distinto el espacio de «p. m.» y React lo marca como error.
  hourCycle: "h23",
  timeZone: "America/Bogota",
});

/**
 * Pago de pensión reportado por la familia (llave Bre-B, Nequi, transferencia).
 * Secretaría lo coteja con el extracto: confirma con el monto realmente
 * recibido (se abona en cartera) o lo rechaza con una nota para la familia.
 */
export function ChargeReportCard({ row }: { row: ChargeReportRow }) {
  const [state, action, pending] = useActionState<ReportActionState, FormData>(reviewChargeReportAction, {
    status: "idle",
  });
  const [rejecting, setRejecting] = useState(false);
  useEffect(() => {
    if (state.status === "success" && state.message) emitToast({ title: "Pago revisado", description: state.message, tone: "success" });
    if (state.status === "error" && state.message) emitToast({ title: "No se pudo guardar", description: state.message, tone: "error" });
  }, [state]);

  const referenceMismatch = !row.referenceCode.includes(row.expectedReference);

  return (
    <li className="card grid gap-4 bg-white lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
      <div className="grid gap-1">
        <p className="text-xs font-extrabold tracking-wide text-cobalt uppercase">{row.concept}</p>
        <p className="font-extrabold text-navy">{row.studentName}</p>
        <p className="text-xs text-muted">Grupo {row.groupName} · reportó {row.reporterName}</p>
        <p className="text-xs text-muted">
          {row.months.length > 1 ? `Saldo de los ${row.months.length} meses` : "Saldo de la cuota"}:{" "}
          <strong className="text-navy tabular">{formatCop(row.chargePendingCop)}</strong>
        </p>
        {row.months.length > 1 && (
          <div className="mt-1 grid gap-1 rounded-control border border-cobalt/20 bg-cloud/60 p-2 text-xs">
            <p className="font-bold text-navy">Pago de {row.months.length} meses con un solo comprobante</p>
            <ul className="grid gap-0.5">
              {row.months.map((m) => (
                <li key={m.concept} className="flex justify-between gap-3 text-ink-2">
                  <span>{m.concept}</span>
                  <span className="font-semibold text-navy tabular">{formatCop(m.amountCop)}</span>
                </li>
              ))}
            </ul>
            <p className="text-muted">
              Lo que ingrese se abona mes a mes en este orden; si no alcanza, los últimos meses quedan pendientes.
            </p>
          </div>
        )}
      </div>

      <dl className="grid gap-1.5 rounded-control bg-bg-2/70 p-3 text-xs">
        <Pair label="Medio" value={PAYMENT_CHANNEL_LABELS[row.channel]} />
        <Pair label="Comprobante" value={row.referenceCode} mono />
        <Pair label="Fecha del pago" value={row.paidOn} />
        <Pair label="Reportado" value={dateTimeFmt.format(row.createdAt)} />
        <Pair label="Monto reportado" value={<span className="font-black tabular">{formatCop(row.amountCop)}</span>} />
        <Pair label="Ref. esperada" value={row.expectedReference} mono />
        {referenceMismatch && (
          <p className="flex items-start gap-1 font-semibold text-orange-solid">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Busca en el extracto por monto, fecha y comprobante: la familia no usó la referencia sugerida.
          </p>
        )}
        {row.hasReceipt && (
          <a
            href={`/api/matriculas/documentos?tipo=reporte&id=${row.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 font-bold text-cobalt"
          >
            <Receipt className="size-3.5" aria-hidden /> Ver comprobante <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </dl>

      <form action={action} className="grid gap-2">
        <input type="hidden" name="reportId" value={row.id} />
        <label className="grid gap-1 text-xs font-bold text-muted">
          Monto que ingresó (según extracto)
          <input
            name="amountCop"
            inputMode="numeric"
            defaultValue={Math.min(row.amountCop, row.chargePendingCop)}
            className="input min-h-10 text-sm font-bold tabular"
          />
        </label>
        {rejecting && (
          <label className="grid gap-1 text-xs font-bold text-muted">
            Motivo del rechazo (lo verá la familia)
            <textarea
              name="note"
              required
              minLength={5}
              rows={2}
              placeholder="Ej. El comprobante no aparece en el extracto de la llave Bre-B."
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
                <CheckCircle2 className="size-3.5" aria-hidden /> {pending ? "Guardando…" : "Confirmar y abonar"}
              </button>
              <button type="button" onClick={() => setRejecting(true)} className="inline-flex items-center gap-1 rounded-control border border-line-2 px-3 py-2 text-xs font-bold text-red-solid hover:bg-red-l/50">
                <XCircle className="size-3.5" aria-hidden /> Rechazar
              </button>
            </>
          )}
        </div>
      </form>
    </li>
  );
}

function Pair({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-muted">{label}</dt>
      <dd className={`font-semibold text-navy ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

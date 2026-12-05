import { CheckCircle2, Clock, ShieldAlert, XCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PublicFrame } from "@/components/layout/PublicFrame";
import { IconBubble } from "@/components/ui/IconBubble";
import { pillButtonClass } from "@/components/ui/PillButton";
import { formatCop } from "@/modules/matriculas/catalog";
import { applyWompiTransaction, fetchWompiTransaction } from "@/modules/siga/cartera/online-payments";

export const metadata: Metadata = { title: "Resultado del pago", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Regreso desde la pasarela. La URL trae `?id=` pero NO se le cree: se consulta
 * la transacción en Wompi con la llave privada y solo así se abona (idempotente,
 * igual que el evento firmado). No muestra datos personales.
 */
export default async function PagoResultadoPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id = "" } = await searchParams;
  const tx = /^[\w-]{5,80}$/.test(id) ? await fetchWompiTransaction(id) : null;
  const outcome = tx ? await applyWompiTransaction(tx, "lookup") : null;

  const status = outcome?.found ? (tx?.status ?? "PENDING") : null;
  const view =
    status === "APPROVED" && !outcome?.anomaly
      ? {
          tone: "green" as const,
          icon: CheckCircle2,
          title: "¡Pago aprobado!",
          text: "El pago quedó registrado y ya se ve en el estado de cuenta.",
        }
      : status === "APPROVED"
        ? {
            tone: "orange" as const,
            icon: ShieldAlert,
            title: "Pago recibido, en revisión",
            text: "La pasarela aprobó el pago, pero Tesorería debe revisarlo antes de abonarlo. Te contactaremos si hace falta.",
          }
        : status === "PENDING"
          ? {
              tone: "blue" as const,
              icon: Clock,
              title: "Pago en proceso",
              text: "Tu banco aún no confirma el pago. Cuando lo haga, se abonará solo; no vuelvas a pagar.",
            }
          : status
            ? {
                tone: "red" as const,
                icon: XCircle,
                title: "El pago no se completó",
                text: "No se descontó dinero o el banco lo rechazó. Puedes intentar de nuevo o usar la llave Bre-B / Nequi.",
              }
            : {
                tone: "blue" as const,
                icon: ShieldAlert,
                title: "No encontramos el pago",
                text: "Si pagaste, la confirmación puede tardar unos minutos. Revisa tu estado de cuenta más tarde.",
              };
  const Icon = view.icon;
  const back = outcome?.target === "admission" ? "/matriculas" : "/siga/cartera";

  return (
    <PublicFrame>
      <div className="card card-lg grid justify-items-center gap-4 text-center">
        <IconBubble tone={view.tone}>
          <Icon className="size-6" aria-hidden />
        </IconBubble>
        <h1 className="text-step-2 font-black text-navy">{view.title}</h1>
        <p className="max-w-md text-sm text-muted">{view.text}</p>
        {outcome?.found && (
          <dl className="grid w-full max-w-sm grid-cols-2 gap-2 rounded-control border border-line bg-bg-2/60 p-3 text-left text-sm">
            <dt className="text-muted">Referencia</dt>
            <dd className="font-bold text-navy tabular">{outcome.reference}</dd>
            <dt className="text-muted">Valor</dt>
            <dd className="font-bold text-navy tabular">{formatCop(outcome.amountCop ?? 0)}</dd>
            {outcome.receipt && (
              <>
                <dt className="text-muted">Recibo</dt>
                <dd className="font-bold text-green-solid tabular">{outcome.receipt}</dd>
              </>
            )}
          </dl>
        )}
        <Link href={back} className={pillButtonClass({ variant: "navy" })}>
          {outcome?.target === "admission" ? "Volver a mi solicitud" : "Ver mi estado de cuenta"}
        </Link>
      </div>
    </PublicFrame>
  );
}

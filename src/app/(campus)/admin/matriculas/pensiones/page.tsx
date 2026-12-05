import { Settings2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MonthlyCollectionBoard } from "@/components/pagos/MonthlyCollectionBoard";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { getMonthlyCollection } from "@/modules/siga/cartera/collection-queries";
import { appBaseUrl, getFamilyPaymentOptions } from "@/modules/siga/cartera/payment-settings";

export const metadata: Metadata = { title: "Cobro mensual de pensiones · Tesorería" };
export const dynamic = "force-dynamic";

/** Mes por defecto: el mes escolar en curso (Feb–Nov); fuera del año escolar, Febrero. */
function defaultMonth(): number {
  const m = Number(todayInBogota().slice(5, 7));
  return m >= 2 && m <= 11 ? m : 2;
}

export default async function PensionesPage({
  searchParams,
}: {
  searchParams: Promise<{ anio?: string; mes?: string }>;
}) {
  const actor = await requireSession();
  if (!can(actor.role, "billing.manage")) redirect("/dashboard");

  const sp = await searchParams;
  const rawMonth = Number(sp.mes);
  const month = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].includes(rawMonth) ? rawMonth : defaultMonth();
  const year = Number(sp.anio) || null;

  const [data, options] = await Promise.all([getMonthlyCollection(year, month), getFamilyPaymentOptions()]);
  const portalUrl = `${appBaseUrl() ?? ""}/siga/cartera`;

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="kicker">Finanzas · Pensiones</p>
          <h1 className="mt-1 text-step-3">Cobro mensual de pensiones</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Revisa un mes a la vez: quién está al día, quién tiene saldo y quién ya reportó su pago. Envía recordatorios
            con la llave, Nequi y PSE ya escritos.
          </p>
        </div>
        <Link href="/admin/medios-de-pago" className="inline-flex items-center gap-1.5 rounded-control border border-line-2 bg-white px-3.5 py-2 text-xs font-bold text-navy no-underline hover:bg-cloud">
          <Settings2 className="size-3.5" aria-hidden /> Medios de pago
        </Link>
      </header>
      <MonthlyCollectionBoard data={data} options={options} portalUrl={portalUrl} />
    </div>
  );
}

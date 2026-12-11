import { CheckCircle2, Info, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { MatriculasHero } from "@/components/matriculas/MatriculasHero";
import { PublicPayPortal } from "@/components/pagos/PublicPayPortal";
import { ToastViewport } from "@/components/ui/ToastViewport";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { getSession } from "@/modules/core/auth/session";
import { getFamilyPaymentOptions } from "@/modules/siga/cartera/payment-settings";

export const metadata: Metadata = { title: "Pagar pensiones · Liceo Lunita de Chía" };

/**
 * Pago de pensiones y cobros de estudiantes ya matriculados, sin usuario ni
 * contraseña. Vive aparte de `/matriculas` (admisiones) para que la familia
 * que viene a pagar llegue directo al formulario. `/matriculas?seccion=pagos`
 * (enlace del sitio web) redirige aquí.
 */
export default async function PagosPage() {
  const [session, paymentOptions] = await Promise.all([getSession(), getFamilyPaymentOptions()]);
  const today = todayInBogota();

  return (
    <div data-stage="institucional" className="min-h-dvh bg-[#F6F8FC] text-ink">
      <MatriculasHero today={today} hasSession={Boolean(session)} variant="pagos" />

      <main id="contenido" className="mx-auto grid w-full max-w-6xl gap-4 px-5 pt-6 pb-16 sm:px-8">
        <div id="pagar" className="scroll-mt-4">
          <PublicPayPortal options={paymentOptions} today={today} />
        </div>

        <p className="flex items-start gap-2 rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-2">
          <Info className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
          <span>
            ¿El estudiante es <strong className="text-navy">nuevo en el colegio</strong>? La primera matrícula se paga con el
            código de radicado en{" "}
            <Link href="/matriculas?seccion=expediente#tareas" className="font-bold text-cobalt underline underline-offset-2 hover:text-navy">
              Continuar mi proceso
            </Link>
            .
          </span>
        </p>
      </main>

      <footer className="border-t border-line bg-white py-6">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-xs text-muted sm:px-8">
          <p className="inline-flex items-center gap-1.5 font-semibold text-navy">
            <Lock className="size-3.5 text-cobalt" aria-hidden />
            Liceo Lunita de Chía · Protección de datos de menores (Ley 1581 de 2012)
          </p>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1 font-semibold text-green-solid">
              <CheckCircle2 className="size-3.5" aria-hidden /> Pagos verificados por Secretaría
            </span>
            <Link href="/matriculas" className="font-bold text-cobalt no-underline hover:underline">
              Matrículas 2027
            </Link>
          </div>
        </div>
      </footer>

      <ToastViewport />
    </div>
  );
}

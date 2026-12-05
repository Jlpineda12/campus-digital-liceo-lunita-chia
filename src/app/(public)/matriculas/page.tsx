import { CheckCircle2, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { MatriculasHero } from "@/components/matriculas/MatriculasHero";
import { getFamilyPaymentOptions } from "@/modules/siga/cartera/payment-settings";
import { PublicAdmissionsPortal } from "@/components/matriculas/PublicAdmissionsPortal";
import { ToastViewport } from "@/components/ui/ToastViewport";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { getSession } from "@/modules/core/auth/session";
import {
  listGuardianRenewalCandidates,
  listPublicGradesForAdmission,
  lookupPublicApplication,
} from "@/modules/matriculas/queries";

export const metadata: Metadata = { title: "Matrícula en línea 2027 · Liceo Lunita de Chía" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const single = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);


/**
 * Ruta pública estable del contrato con el sitio Astro (REGLAS.md §1.3).
 * Diseño editorial amplio (`max-w-6xl`) con cabecera cósmica Lunita y lienzo luminoso.
 */
export default async function MatriculasPage({ searchParams }: { searchParams: SearchParams }) {
  const [sp, session, grades] = await Promise.all([
    searchParams,
    getSession(),
    listPublicGradesForAdmission(),
  ]);

  const radicado = (single(sp.radicado) ?? "").trim();
  const doc = (single(sp.doc) ?? "").trim();

  const [renewalCandidates, lookedUpApp, paymentOptions] = await Promise.all([
    session?.user.role === "GUARDIAN" ? listGuardianRenewalCandidates(session.user.id) : Promise.resolve([]),
    radicado && doc ? lookupPublicApplication(radicado, doc) : Promise.resolve(null),
    getFamilyPaymentOptions(),
  ]);

  return (
    <div data-stage="institucional" className="min-h-dvh bg-[#F6F8FC] text-ink">
      <MatriculasHero today={todayInBogota()} hasSession={Boolean(session)} />

      {/* Contenido principal amplio flotando sobre el hero */}
      <main id="contenido" className="mx-auto w-full max-w-6xl px-5 pt-6 pb-16 sm:px-8">
        <PublicAdmissionsPortal
          grades={grades}
          renewalCandidates={renewalCandidates}
          isLoggedGuardian={session?.user.role === "GUARDIAN"}
          lookedUpApp={lookedUpApp}
          lookupQuery={{ radicado, doc }}
          today={todayInBogota()}
          paymentOptions={paymentOptions}
          initialMode={single(sp.seccion) === "pagos" ? "pay" : undefined}
        />
      </main>

      <footer className="border-t border-line bg-white py-6">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 text-xs text-muted sm:px-8">
          <p className="inline-flex items-center gap-1.5 font-semibold text-navy">
            <Lock className="size-3.5 text-cobalt" aria-hidden />
            Liceo Lunita de Chía · Protección de datos de menores (Ley 1581 de 2012)
          </p>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1 font-semibold text-green-solid">
              <CheckCircle2 className="size-3.5" aria-hidden /> Documentos en almacenamiento privado
            </span>
            <Link href="/login" className="font-bold text-cobalt no-underline hover:underline">
              Acceso familias y docentes
            </Link>
          </div>
        </div>
      </footer>

      <ToastViewport />
    </div>
  );
}

import { CheckCircle2, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MatriculasHero } from "@/components/matriculas/MatriculasHero";
import { getFamilyPaymentOptions } from "@/modules/siga/cartera/payment-settings";
import { PublicAdmissionsPortal } from "@/components/matriculas/PublicAdmissionsPortal";
import { ToastViewport } from "@/components/ui/ToastViewport";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { getSession } from "@/modules/core/auth/session";
import { getTicketedApplication } from "@/modules/matriculas/public-lookup";
import { listPublicGradesForAdmission } from "@/modules/matriculas/queries";

export const metadata: Metadata = { title: "Matrícula en línea 2027 · Liceo Lunita de Chía" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const single = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);


const RADICADO_RE = /^[A-Z0-9-]{4,40}$/;

/**
 * Ruta pública estable del contrato con el sitio Astro (REGLAS.md §1.3).
 * Diseño editorial amplio (`max-w-6xl`) con cabecera cósmica Lunita y lienzo luminoso.
 *
 * Parámetros admitidos: `?seccion=expediente`, `?seccion=pagos` (redirige a
 * `/pagos`) y `?radicado=` (solo para
 * precargar el código). Los documentos de identidad nunca van en la URL: el
 * expediente se abre por POST y queda en una cookie httpOnly firmada.
 */
export default async function MatriculasPage({ searchParams }: { searchParams: SearchParams }) {
  const [sp, session, grades, lookedUpApp, paymentOptions] = await Promise.all([
    searchParams,
    getSession(),
    listPublicGradesForAdmission(),
    getTicketedApplication(),
    getFamilyPaymentOptions(),
  ]);

  const rawRadicado = (single(sp.radicado) ?? "").trim().toUpperCase();
  const radicado = RADICADO_RE.test(rawRadicado) ? rawRadicado : "";

  // Enlaces viejos `?radicado=…&doc=…`: se descarta el documento y se reescribe
  // la URL para que no siga en la barra ni en el historial.
  if (sp.doc !== undefined) {
    redirect(`/matriculas?seccion=expediente${radicado ? `&radicado=${encodeURIComponent(radicado)}` : ""}`);
  }

  const seccion = single(sp.seccion);
  // El pago de pensiones tiene su propia página; el enlace del sitio web sigue funcionando.
  if (seccion === "pagos") redirect("/pagos");

  return (
    <div data-stage="institucional" className="min-h-dvh bg-[#F6F8FC] text-ink">
      <MatriculasHero today={todayInBogota()} hasSession={Boolean(session)} />

      {/* Contenido principal amplio flotando sobre el hero */}
      <main id="contenido" className="mx-auto w-full max-w-6xl px-5 pt-6 pb-16 sm:px-8">
        <PublicAdmissionsPortal
          // Los atajos (?seccion=…) vuelven a montar el portal en la tarea elegida.
          key={seccion ?? "inicio"}
          grades={grades}
          lookedUpApp={lookedUpApp}
          prefillRadicado={radicado}
          today={todayInBogota()}
          paymentOptions={paymentOptions}
          initialMode={seccion === "expediente" || radicado ? "track" : undefined}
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

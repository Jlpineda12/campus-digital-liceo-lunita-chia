import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SimatBoard } from "@/components/pagos/SimatBoard";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { simatWindow } from "@/modules/matriculas/simat";
import { getSimatBoard } from "@/modules/matriculas/simat-queries";

export const metadata: Metadata = { title: "Registro SIMAT · Secretaría" };
/** Datos sensibles de menores: siempre dinámico, nunca en caché. */
export const dynamic = "force-dynamic";

const TARGET_YEAR = 2027;

export default async function SimatPage() {
  const actor = await requireSession();
  if (!can(actor.role, "simat.export")) redirect("/dashboard");
  const rows = await getSimatBoard(TARGET_YEAR);

  return (
    <div className="grid gap-6">
      <header>
        <p className="kicker">Secretaría · Matrículas {TARGET_YEAR}</p>
        <h1 className="mt-1 text-step-3">Registro en el SIMAT</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Cada matrícula formalizada queda lista para el SIMAT con los datos del formulario. Carga muchos estudiantes a la
          vez con un solo archivo y lleva el control de quién ya quedó registrado.
        </p>
      </header>
      <SimatBoard rows={rows} year={TARGET_YEAR} reportWindow={simatWindow(TARGET_YEAR)} />
    </div>
  );
}

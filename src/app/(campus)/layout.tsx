import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { CampusShell } from "@/components/layout/CampusShell";
import { requireSession } from "@/modules/core/auth/guards";
import { getCampusShellData } from "@/modules/core/dashboard/shell";

/** Rutas protegidas del Campus: exigen sesión verificada en servidor. */
export default async function CampusLayout({ children }: { children: ReactNode }) {
  const user = await requireSession();
  // Contraseña temporal de Secretaría: no se entra al Campus hasta definir una propia.
  if (user.mustChangePassword) redirect("/cambiar-clave");
  const shell = await getCampusShellData(user);
  return <CampusShell shell={shell}>{children}</CampusShell>;
}

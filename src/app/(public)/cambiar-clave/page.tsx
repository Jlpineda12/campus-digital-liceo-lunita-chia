import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NewPasswordForm } from "@/components/auth/NewPasswordForm";
import { PublicFrame } from "@/components/layout/PublicFrame";
import { logoutAction } from "@/modules/core/auth/actions";
import { requireSession } from "@/modules/core/auth/guards";

export const metadata: Metadata = { title: "Crea tu contraseña" };

/**
 * Primer ingreso con la contraseña temporal que entregó Secretaría: antes de
 * entrar al Campus la persona define su propia contraseña.
 */
export default async function CambiarClavePage() {
  const user = await requireSession();
  if (!user.mustChangePassword) redirect("/dashboard");

  return (
    <PublicFrame narrow>
      <div className="card card-lg animate-pop-in">
        <span className="grid size-14 place-items-center rounded-icon bg-sky-l text-sky-solid">
          <KeyRound className="size-7" aria-hidden />
        </span>
        <h1 className="mt-4 text-step-3">¡Bienvenido(a), {user.firstName}!</h1>
        <p className="mt-2 mb-6 text-muted">
          Ingresaste con la contraseña temporal de tu ficha. Ahora crea una contraseña propia que solo tú (y tu
          familia) conozcan. No uses tu nombre ni tu documento.
        </p>
        <NewPasswordForm mode="firstLogin" />
        <form action={logoutAction} className="mt-4">
          <button type="submit" className="text-sm font-bold text-cobalt underline-offset-2 hover:underline">
            Salir sin cambiarla
          </button>
        </form>
      </div>
    </PublicFrame>
  );
}

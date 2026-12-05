import { Smartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MfaSetupPanel } from "@/components/auth/MfaForms";
import { PublicFrame } from "@/components/layout/PublicFrame";
import { logoutAction } from "@/modules/core/auth/actions";
import { requireSession } from "@/modules/core/auth/guards";
import { getMfaState } from "@/modules/core/auth/mfa";
import { canUseMfa, MFA_REQUIRED_ROLES, mfaRequiredFor } from "@/modules/core/auth/mfa-policy";

export const metadata: Metadata = { title: "Autenticador" };

/**
 * Activación y manejo del autenticador del personal. Para administración es
 * obligatorio: `requireSession` envía aquí hasta que quede activo.
 */
export default async function AutenticadorPage() {
  const user = await requireSession({ allowPendingMfa: true });
  if (!canUseMfa(user.role)) redirect("/dashboard");
  const state = await getMfaState(user.id);
  const mandatory = MFA_REQUIRED_ROLES.includes(user.role);
  const blocking = mfaRequiredFor(user.role) && !state.enabled;

  return (
    <PublicFrame narrow>
      <div className="card card-lg animate-pop-in">
        <span className="grid size-14 place-items-center rounded-icon bg-sky-l text-sky-solid">
          <Smartphone className="size-7" aria-hidden />
        </span>
        <h1 className="mt-4 text-step-3">Autenticador del celular</h1>
        <p className="mt-2 mb-6 text-muted">
          {blocking
            ? `${user.firstName}, tu cuenta maneja pagos y datos de familias: antes de continuar activa la verificación en dos pasos. Tardas un minuto.`
            : "Además de tu contraseña, te pediremos un código de 6 dígitos de tu celular al ingresar. Así nadie entra con solo robar tu contraseña."}
        </p>
        <MfaSetupPanel enabled={state.enabled} mandatory={mandatory} recoveryLeft={state.recoveryLeft} />
        <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-line pt-4 text-sm">
          {!blocking && (
            <Link href="/dashboard" className="font-bold text-cobalt underline-offset-2 hover:underline">
              Volver al Campus
            </Link>
          )}
          <form action={logoutAction}>
            <button type="submit" className="font-bold text-muted underline-offset-2 hover:underline">
              Cerrar sesión
            </button>
          </form>
        </div>
      </div>
    </PublicFrame>
  );
}

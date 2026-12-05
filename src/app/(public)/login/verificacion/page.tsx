import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MfaLoginForm } from "@/components/auth/MfaForms";
import { PublicFrame } from "@/components/layout/PublicFrame";
import { getMfaLoginChallenge } from "@/modules/core/auth/mfa";

export const metadata: Metadata = { title: "Verificación en dos pasos" };

/**
 * Segundo paso del ingreso del personal: la contraseña ya fue correcta y falta
 * el código de 6 dígitos del autenticador (o un código de recuperación).
 */
export default async function VerificacionPage() {
  const challenge = await getMfaLoginChallenge();
  if (!challenge) redirect("/login?verificacion=vencida");

  return (
    <PublicFrame narrow>
      <div className="card card-lg animate-pop-in">
        <span className="grid size-14 place-items-center rounded-icon bg-sky-l text-sky-solid">
          <ShieldCheck className="size-7" aria-hidden />
        </span>
        <h1 className="mt-4 text-step-3">Verificación en dos pasos</h1>
        <p className="mt-2 mb-6 text-muted">
          Abre tu app de autenticación (Google Authenticator, Microsoft Authenticator…) y escribe el código de 6 dígitos de
          «Liceo Lunita». Cambia cada 30 segundos.
        </p>
        <MfaLoginForm />
      </div>
    </PublicFrame>
  );
}

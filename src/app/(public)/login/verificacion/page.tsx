import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginSecondStep } from "@/components/auth/SecondFactor";
import { PublicFrame } from "@/components/layout/PublicFrame";
import { getChallenge, getFactorSummary } from "@/modules/core/auth/second-factor";

export const metadata: Metadata = { title: "Confirma que eres tú" };

/**
 * Segundo paso del ingreso del personal, sin instalar nada: huella / Face ID /
 * PIN del equipo (llave de acceso) o un código de 6 dígitos al correo.
 */
export default async function VerificacionPage() {
  const challenge = await getChallenge("login");
  if (!challenge) redirect("/login?verificacion=vencida");
  const f = await getFactorSummary(challenge.userId);

  return (
    <PublicFrame narrow>
      <div className="card card-lg animate-pop-in">
        <span className="grid size-14 place-items-center rounded-icon bg-sky-l text-sky-solid">
          <ShieldCheck className="size-7" aria-hidden />
        </span>
        <h1 className="mt-4 text-step-3">Confirma que eres tú</h1>
        <p className="mt-2 mb-6 text-muted">
          {f.passkeys > 0
            ? "Tu contraseña es correcta. Para terminar, usa la huella, Face ID o PIN de este equipo, o pide un código a tu correo."
            : "Tu contraseña es correcta. Para terminar, te enviamos un código de 6 dígitos a tu correo. No necesitas instalar nada."}
        </p>
        <LoginSecondStep hasPasskey={f.passkeys > 0} hasTotp={f.totp} maskedEmail={f.maskedEmail} />
      </div>
    </PublicFrame>
  );
}

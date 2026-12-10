import { Fingerprint, Laptop, ShieldCheck, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MfaSetupPanel } from "@/components/auth/MfaForms";
import { AddPasskeyButton, ConfirmIdentity, PasskeyList, TrustedDevicesPanel } from "@/components/auth/SecondFactor";
import { PublicFrame } from "@/components/layout/PublicFrame";
import { requireSession } from "@/modules/core/auth/guards";
import { getMfaState } from "@/modules/core/auth/mfa";
import { canUseMfa } from "@/modules/core/auth/mfa-policy";
import {
  confirmationPending,
  getFactorSummary,
  listPasskeys,
  listTrustedDevices,
} from "@/modules/core/auth/second-factor";
import { skipPasskeyInviteAction } from "@/modules/core/auth/second-factor-actions";

export const metadata: Metadata = { title: "Seguridad de tu cuenta" };
export const dynamic = "force-dynamic";

function safeNext(value: string | string[] | undefined): string {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : "/dashboard";
}

/**
 * Seguridad de ingreso del personal: llaves de acceso (huella / Face ID / PIN),
 * equipos recordados y, como opción avanzada, la app autenticadora.
 * Con `?bienvenida=1` es la invitación que aparece tras ingresar con código al correo.
 */
export default async function SeguridadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSession();
  if (!canUseMfa(user.role)) redirect("/dashboard");
  const sp = await searchParams;
  const welcome = sp.bienvenida === "1";
  const next = safeNext(sp.siguiente);

  const [f, keys, devices, totp, pending] = await Promise.all([
    getFactorSummary(user.id),
    listPasskeys(user.id),
    listTrustedDevices(user.id),
    getMfaState(user.id),
    confirmationPending(user),
  ]);
  const factorProps = { hasPasskey: f.passkeys > 0, hasTotp: f.totp, maskedEmail: f.maskedEmail };

  if (welcome && keys.length === 0) {
    return (
      <PublicFrame narrow>
        <div className="card card-lg animate-pop-in grid gap-5">
          <span className="grid size-16 place-items-center rounded-icon bg-yellow-l text-navy">
            <Fingerprint className="size-9" aria-hidden />
          </span>
          <div>
            <h1 className="text-step-3">¿Entrar más rápido la próxima vez?</h1>
            <p className="mt-2 text-muted">
              {user.firstName}, activa la huella, Face ID o el PIN de este equipo. La próxima vez solo pones tu
              contraseña y tocas el lector: sin esperar códigos en el correo. Es más seguro y no instalas nada.
            </p>
          </div>
          <ol className="grid gap-2 text-sm text-ink-2">
            <li className="flex gap-2"><b className="text-navy">1.</b> Toca «Activar» abajo.</li>
            <li className="flex gap-2"><b className="text-navy">2.</b> Tu equipo te pedirá la huella, la cara o el PIN.</li>
            <li className="flex gap-2"><b className="text-navy">3.</b> ¡Listo! Nadie más puede usarla: no sale de tu equipo.</li>
          </ol>
          {pending ? (
            <ConfirmIdentity {...factorProps} description="Tu confirmación venció. Confírmala de nuevo para activar la huella." />
          ) : (
            <AddPasskeyButton label="Activar en este equipo" />
          )}
          <div className="flex flex-wrap items-center gap-4 border-t border-line pt-4 text-sm">
            <Link href={next} className="font-bold text-cobalt underline-offset-2 hover:underline">
              Seguir al Campus
            </Link>
            <form action={skipPasskeyInviteAction}>
              <input type="hidden" name="siguiente" value={next} />
              <button type="submit" className="font-bold text-muted underline-offset-2 hover:underline">
                Ahora no (recordármelo en 30 días)
              </button>
            </form>
          </div>
        </div>
      </PublicFrame>
    );
  }

  return (
    <PublicFrame narrow>
      <div className="card card-lg animate-pop-in grid gap-6">
        <header>
          <span className="grid size-14 place-items-center rounded-icon bg-sky-l text-sky-solid">
            <ShieldCheck className="size-7" aria-hidden />
          </span>
          <h1 className="mt-4 text-step-3">Seguridad de tu cuenta</h1>
          <p className="mt-2 text-muted">
            Además de tu contraseña, confirmamos que eres tú con la huella / Face ID de tu equipo o con un código a tu
            correo{f.maskedEmail ? ` (${f.maskedEmail})` : ""}. Así nadie entra con solo robar tu contraseña.
          </p>
        </header>

        {pending && <ConfirmIdentity {...factorProps} description="Para ver y cambiar tus llaves, confirma primero que eres tú." />}

        <section aria-labelledby="llaves" className="grid gap-3">
          <h2 id="llaves" className="flex items-center gap-2 text-base font-extrabold text-navy">
            <Fingerprint className="size-5 text-cobalt" aria-hidden /> Llaves de acceso (huella, Face ID o PIN)
          </h2>
          <p className="text-sm text-muted">
            Una por cada equipo que uses (computador del colegio, tu celular…). Si pierdes uno, quítalo aquí.
          </p>
          {!pending && (
            <>
              <PasskeyList
                passkeys={keys.map((k) => ({
                  id: k.id,
                  label: k.label,
                  createdAt: k.createdAt.toISOString(),
                  lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
                }))}
              />
              <AddPasskeyButton label={keys.length ? "Agregar este equipo" : "Activar huella / Face ID en este equipo"} />
            </>
          )}
        </section>

        <section aria-labelledby="equipos" className="grid gap-3 border-t border-line pt-5">
          <h2 id="equipos" className="flex items-center gap-2 text-base font-extrabold text-navy">
            <Laptop className="size-5 text-cobalt" aria-hidden /> Equipos recordados
          </h2>
          <p className="text-sm text-muted">
            En estos equipos no te pedimos el segundo paso durante 30 días. Si usaste un computador que no es tuyo, olvídalos.
          </p>
          <TrustedDevicesPanel devices={devices.map((d) => ({ label: d.label, createdAt: d.createdAt.toISOString() }))} />
        </section>

        <details id="app-autenticadora" className="group border-t border-line pt-5">
          <summary className="flex cursor-pointer items-center gap-2 text-base font-extrabold text-navy">
            <Smartphone className="size-5 text-cobalt" aria-hidden /> App autenticadora (opcional, avanzado)
            {totp.enabled && <span className="text-xs font-bold text-green-solid">· activa</span>}
          </summary>
          <div className="mt-4">
            {pending && !totp.enabled ? (
              <p className="text-sm text-muted">Confirma que eres tú (arriba) para configurarla.</p>
            ) : (
              <MfaSetupPanel enabled={totp.enabled} mandatory={false} recoveryLeft={totp.recoveryLeft} />
            )}
          </div>
        </details>

        <div className="border-t border-line pt-4 text-sm">
          <Link href={next} className="font-bold text-cobalt underline-offset-2 hover:underline">
            Volver al Campus
          </Link>
        </div>
      </div>
    </PublicFrame>
  );
}

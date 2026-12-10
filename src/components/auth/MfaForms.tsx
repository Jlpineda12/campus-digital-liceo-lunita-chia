"use client";

import { Check, Copy, Download, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useActionState, useId, useState, useTransition } from "react";
import { copyText } from "@/components/pagos/FamilyPayPanel";
import { pillButtonClass } from "@/components/ui/PillButton";
import {
  beginMfaEnrollmentAction,
  confirmMfaEnrollmentAction,
  disableMfaAction,
  regenerateRecoveryCodesAction,
  type MfaActionState,
} from "@/modules/core/auth/mfa-actions";

const IDLE: MfaActionState = { status: "idle" };

function CodeInput({ id, recovery = false, describedBy }: { id: string; recovery?: boolean; describedBy?: string }) {
  return recovery ? (
    <input
      id={id}
      name="code"
      required
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      maxLength={9}
      placeholder="XXXX-XXXX"
      aria-describedby={describedBy}
      className="input mt-1 min-h-14 max-w-64 text-center font-mono text-xl font-black tracking-[0.2em] uppercase"
    />
  ) : (
    <input
      id={id}
      name="code"
      required
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      placeholder="000000"
      aria-describedby={describedBy}
      className="input mt-1 min-h-14 max-w-56 text-center font-mono text-2xl font-black tracking-[0.4em] tabular"
    />
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = `Liceo Lunita · códigos de recuperación del autenticador\nCada código sirve UNA sola vez.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "lunita-codigos-recuperacion.txt";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="grid gap-3 rounded-control border border-orange-solid/30 bg-orange-l/40 p-4">
      <p className="text-sm font-bold text-navy">
        Guarda estos códigos en un lugar seguro (fuera del celular). Sirven para entrar si pierdes el celular; cada uno se usa
        una sola vez y no los volveremos a mostrar.
      </p>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm font-bold text-navy">
        {codes.map((c) => (
          <li key={c} className="rounded-control bg-white px-3 py-1.5 text-center">
            {c}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={async () => {
            if (await copyText(codes.join("\n"))) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }
          }}
          className={pillButtonClass({ variant: "outline", size: "sm" })}
        >
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} Copiar
        </button>
        <button type="button" onClick={download} className={pillButtonClass({ variant: "outline", size: "sm" })}>
          <Download className="size-4" aria-hidden /> Descargar .txt
        </button>
      </div>
    </div>
  );
}

/** Activación (QR + primer código) y manejo del autenticador ya activo. */
export function MfaSetupPanel({
  enabled,
  mandatory,
  recoveryLeft,
}: {
  enabled: boolean;
  mandatory: boolean;
  recoveryLeft: number;
}) {
  const id = useId();
  const [setup, setSetup] = useState<MfaActionState>(IDLE);
  const [starting, startTransition] = useTransition();
  const [confirm, confirmAction, confirming] = useActionState(confirmMfaEnrollmentAction, IDLE);
  const [regen, regenAction, regenerating] = useActionState(regenerateRecoveryCodesAction, IDLE);
  const [disable, disableAction, disabling] = useActionState(disableMfaAction, IDLE);

  if (confirm.status === "success" && confirm.recoveryCodes) {
    return (
      <div className="grid gap-4">
        <p role="status" className="flex items-center gap-2 rounded-control border border-green bg-green-l px-4 py-3 text-sm font-bold text-navy">
          <ShieldCheck className="size-5 text-green-solid" aria-hidden /> ¡Listo! La verificación en dos pasos quedó activa.
        </p>
        <RecoveryCodes codes={confirm.recoveryCodes} />
        <div>
          <Link href="/seguridad" className={pillButtonClass({ variant: "navy" })}>
            Ya los guardé · Volver
          </Link>
        </div>
      </div>
    );
  }

  if (enabled) {
    return (
      <div className="grid gap-5">
        <p className="flex items-center gap-2 rounded-control border border-green bg-green-l px-4 py-3 text-sm font-bold text-navy">
          <ShieldCheck className="size-5 text-green-solid" aria-hidden /> Activo · te quedan {recoveryLeft} códigos de
          recuperación.
        </p>

        <form action={regenAction} className="grid gap-2">
          <p className="text-sm font-extrabold text-navy">Generar nuevos códigos de recuperación</p>
          <p className="text-xs text-muted">Los anteriores dejan de servir. Confirma con el código actual de tu app.</p>
          <label htmlFor={`${id}-regen`} className="sr-only">
            Código del autenticador
          </label>
          <CodeInput id={`${id}-regen`} />
          {regen.status === "error" && <p role="alert" className="text-sm font-bold text-red-solid">{regen.message}</p>}
          <div>
            <button type="submit" disabled={regenerating} className={pillButtonClass({ variant: "outline", size: "sm" })}>
              <KeyRound className="size-4" aria-hidden /> Generar códigos
            </button>
          </div>
        </form>
        {regen.status === "success" && regen.recoveryCodes && <RecoveryCodes codes={regen.recoveryCodes} />}

        {mandatory ? (
          <p className="text-xs text-muted">
            Si cambias de celular, otra persona de administración puede restablecer tu acceso.
          </p>
        ) : (
          <form action={disableAction} className="grid gap-2 border-t border-line pt-4">
            <p className="text-sm font-extrabold text-navy">Desactivar</p>
            <label htmlFor={`${id}-off`} className="sr-only">
              Código del autenticador
            </label>
            <CodeInput id={`${id}-off`} />
            {disable.message && (
              <p role={disable.status === "error" ? "alert" : "status"} className="text-sm font-bold text-navy">
                {disable.message}
              </p>
            )}
            <div>
              <button type="submit" disabled={disabling} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                Desactivar autenticador
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  const ready = setup.status === "ready" && setup.qrSvg;
  return (
    <div className="grid gap-5">
      {!ready ? (
        <div className="grid gap-3">
          <p className="text-sm text-ink-2">
            Opcional. Si ya usas una app de códigos, puedes agregarla como otra forma de confirmar. Para la mayoría basta
            con la huella / Face ID o el código al correo.
          </p>
          <ol className="grid list-decimal gap-1.5 pl-5 text-sm text-ink-2">
            <li>
              Abre tu app de códigos (<strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong>…).
            </li>
            <li>Escanea el código QR que te mostraremos.</li>
            <li>Escribe el código de 6 dígitos que aparece en la app.</li>
          </ol>
          {setup.status === "error" && <p role="alert" className="text-sm font-bold text-red-solid">{setup.message}</p>}
          <div>
            <button
              type="button"
              disabled={starting}
              onClick={() => startTransition(async () => setSetup(await beginMfaEnrollmentAction()))}
              className={pillButtonClass({ variant: "navy" })}
            >
              {starting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
              Configurar autenticador
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
          <div
            className="size-[200px] overflow-hidden rounded-control border border-line bg-white"
            role="img"
            aria-label="Código QR para agregar Liceo Lunita a tu app de autenticación"
            // SVG generado en el servidor por la librería qrcode a partir de nuestro propio URI.
            dangerouslySetInnerHTML={{ __html: setup.qrSvg! }}
          />
          <div className="grid gap-3">
            <div>
              <p className="text-xs font-bold text-muted uppercase">¿No puedes escanear? Escribe esta clave</p>
              <p className="mt-1 font-mono text-sm font-bold break-all text-navy">{setup.manualKey}</p>
            </div>
            <form action={confirmAction} className="grid gap-2">
              <label htmlFor={`${id}-confirm`} className="field-label">
                Código de 6 dígitos de la app
              </label>
              <CodeInput id={`${id}-confirm`} describedBy={confirm.message ? `${id}-confirm-err` : undefined} />
              {confirm.message && (
                <p id={`${id}-confirm-err`} role="alert" className="text-sm font-bold text-red-solid">
                  {confirm.message}
                </p>
              )}
              <div>
                <button type="submit" disabled={confirming} className={pillButtonClass({ variant: "navy" })}>
                  {confirming ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
                  Activar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

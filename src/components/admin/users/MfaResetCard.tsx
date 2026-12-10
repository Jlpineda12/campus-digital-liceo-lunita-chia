"use client";

import { Fingerprint, Loader2, ShieldCheck, ShieldOff } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { ConfirmIdentity } from "@/components/auth/SecondFactor";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { resetUserMfaAction, type MfaActionState } from "@/modules/core/auth/mfa-actions";

const IDLE: MfaActionState = { status: "idle" };

/**
 * Segundo paso de una persona del personal (llaves de acceso, app, correo) y,
 * para administración, «Restablecer» cuando perdió o cambió el equipo. Exige
 * escribir RESTABLECER y que quien lo hace haya confirmado su identidad hace
 * poco. Queda en la auditoría (SECOND_FACTOR_RESET_BY_ADMIN).
 */
export function MfaResetCard({
  userId,
  fullName,
  passkeys,
  totp,
  hasEmail,
  mandatory,
  isSelf,
  confirm,
}: {
  userId: string;
  fullName: string;
  passkeys: number;
  totp: boolean;
  hasEmail: boolean;
  mandatory: boolean;
  isSelf: boolean;
  confirm: { hasPasskey: boolean; hasTotp: boolean; maskedEmail: string | null } | null;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(resetUserMfaAction, IDLE);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const done = state.status === "success";
  const hasSomething = (passkeys > 0 || totp) && !done;

  const summary = [
    passkeys > 0 ? `${passkeys} llave${passkeys === 1 ? "" : "s"} de acceso (huella / Face ID)` : null,
    totp ? "app autenticadora" : null,
    hasEmail ? "código al correo" : null,
  ].filter(Boolean);

  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-3 rounded-2xl border border-line bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={`${id}-title`} className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-navy uppercase">
          <Fingerprint className="size-4 text-cobalt" aria-hidden /> Segundo paso al ingresar
        </h3>
        {mandatory ? (
          <Chip tone={hasEmail || passkeys > 0 ? "green" : "orange"}>
            {hasEmail || passkeys > 0 ? "Obligatorio · activo" : "Falta el correo"}
          </Chip>
        ) : (
          <Chip tone={passkeys > 0 || totp ? "green" : "sky"}>{passkeys > 0 || totp ? "Activo" : "Opcional"}</Chip>
        )}
      </div>

      <p className="text-sm text-ink-2">
        {summary.length
          ? `${fullName} puede confirmar con: ${summary.join(", ")}.`
          : `${fullName} no tiene correo registrado: agrégalo para que pueda recibir el código al ingresar.`}
        {!mandatory && " Para su rol es opcional: se activa cuando registra una llave en «Seguridad de ingreso»."}
      </p>

      {state.message && (
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={`text-sm font-bold ${state.status === "error" ? "text-red-solid" : "text-green-solid"}`}
        >
          {state.message}
        </p>
      )}

      {hasSomething && isSelf && (
        <p className="text-xs text-muted">Tus propias llaves se manejan en tu menú de perfil → «Seguridad de ingreso».</p>
      )}

      {hasSomething && !isSelf && !open && (
        <div>
          <button type="button" onClick={() => setOpen(true)} className={pillButtonClass({ variant: "outline", size: "sm" })}>
            <ShieldOff className="size-4" aria-hidden /> Restablecer (perdió o cambió el equipo)
          </button>
        </div>
      )}

      {hasSomething && !isSelf && open && (
        <div className="grid gap-3">
          {confirm && (
            <ConfirmIdentity {...confirm} description="Restablecer el acceso de otra persona es delicado. Confirma primero que eres tú." />
          )}
          <form action={action} className="grid gap-3 rounded-control border border-orange-solid/30 bg-orange-l/40 p-4">
            <input type="hidden" name="userId" value={userId} />
            <p className="text-sm text-navy">
              Úsalo solo si <strong>{fullName}</strong> perdió o cambió su equipo y lo confirmaste con la persona (en persona o
              por llamada). Se borran sus llaves, la app autenticadora y los equipos recordados, y se cierran sus sesiones. Al
              ingresar recibirá un código en su correo.
            </p>
            <label className="grid max-w-xs gap-1 text-xs font-bold text-muted" htmlFor={`${id}-confirm`}>
              Escribe RESTABLECER
              <input
                id={`${id}-confirm`}
                name="confirm"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                className="input min-h-10 text-sm uppercase"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={pending || confirm !== null || typed.trim().toUpperCase() !== "RESTABLECER"}
                className={pillButtonClass({ variant: "navy", size: "sm" })}
              >
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
                Confirmar restablecimiento
              </button>
              <button type="button" onClick={() => setOpen(false)} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

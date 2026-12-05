"use client";

import { Loader2, ShieldCheck, ShieldOff, Smartphone } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { resetUserMfaAction, type MfaActionState } from "@/modules/core/auth/mfa-actions";

const IDLE: MfaActionState = { status: "idle" };

/**
 * Estado del autenticador de un usuario del personal y, para administración,
 * «Restablecer» cuando la persona perdió o cambió el celular. Exige confirmar
 * escribiendo RESTABLECER y, si quien lo hace tiene autenticador, su propio
 * código. Queda en la auditoría (MFA_RESET_BY_ADMIN).
 */
export function MfaResetCard({
  userId,
  fullName,
  enabled,
  mandatory,
  isSelf,
  actorHasMfa,
}: {
  userId: string;
  fullName: string;
  enabled: boolean;
  mandatory: boolean;
  isSelf: boolean;
  actorHasMfa: boolean;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(resetUserMfaAction, IDLE);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const done = state.status === "success";
  const active = enabled && !done;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid gap-3 rounded-2xl border border-line bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={`${id}-title`} className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-navy uppercase">
          <Smartphone className="size-4 text-cobalt" aria-hidden /> Autenticador (verificación en dos pasos)
        </h3>
        {active ? (
          <Chip tone="green">Activo</Chip>
        ) : (
          <Chip tone={mandatory ? "orange" : "sky"}>{mandatory ? "Pendiente · obligatorio" : "No activado"}</Chip>
        )}
      </div>

      <p className="text-sm text-ink-2">
        {active
          ? `${fullName} ingresa con contraseña + código de su celular.`
          : mandatory
            ? `${fullName} deberá configurarlo la próxima vez que ingrese: para su rol es obligatorio.`
            : `${fullName} puede activarlo desde su menú de perfil (opcional para su rol).`}
      </p>

      {state.message && (
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={`text-sm font-bold ${state.status === "error" ? "text-red-solid" : "text-green-solid"}`}
        >
          {state.message}
        </p>
      )}

      {active && isSelf && (
        <p className="text-xs text-muted">
          Tu propio autenticador no se restablece desde aquí: pídeselo a otra persona de administración, o usa uno de tus
          códigos de recuperación.
        </p>
      )}

      {active && !isSelf && !open && (
        <div>
          <button type="button" onClick={() => setOpen(true)} className={pillButtonClass({ variant: "outline", size: "sm" })}>
            <ShieldOff className="size-4" aria-hidden /> Restablecer autenticador
          </button>
        </div>
      )}

      {active && !isSelf && open && (
        <form action={action} className="grid gap-3 rounded-control border border-orange-solid/30 bg-orange-l/40 p-4">
          <input type="hidden" name="userId" value={userId} />
          <p className="text-sm text-navy">
            Úsalo solo si <strong>{fullName}</strong> perdió o cambió el celular y lo confirmaste con la persona (en
            persona o por llamada). Su autenticador y sus códigos de recuperación dejan de servir y lo configurará de nuevo
            al ingresar.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-bold text-muted" htmlFor={`${id}-confirm`}>
              Escribe RESTABLECER
              <input
                id={`${id}-confirm`}
                name="confirm"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
                className="input min-h-10 text-sm uppercase"
              />
            </label>
            {actorHasMfa && (
              <label className="grid gap-1 text-xs font-bold text-muted" htmlFor={`${id}-code`}>
                Tu código del autenticador
                <input
                  id={`${id}-code`}
                  name="code"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  className="input min-h-10 font-mono text-sm tracking-[0.3em]"
                />
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={pending || confirm.trim().toUpperCase() !== "RESTABLECER"}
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
      )}
    </section>
  );
}

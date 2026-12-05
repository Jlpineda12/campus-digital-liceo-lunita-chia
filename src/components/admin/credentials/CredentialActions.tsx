"use client";

import { KeyRound, Printer, RotateCcw, ShieldCheck, UserPlus } from "lucide-react";
import { useActionState, useEffect, useTransition } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import {
  generateCredentialsAction,
  markCredentialsDeliveredAction,
  resetCredentialAction,
  type CredentialActionState,
  type IssuedCredentialView,
} from "@/modules/core/credentials/actions";

const INITIAL: CredentialActionState = { status: "idle" };

/** Campos ocultos con los filtros vigentes (la acción vuelve a validarlos en el servidor). */
export type FilterFields = Record<string, string>;

function HiddenFilters({ fields }: { fields: FilterFields }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
    </>
  );
}

function useResultToast(state: CredentialActionState, errorTitle: string) {
  useEffect(() => {
    if (state.status === "success" && state.message) emitToast({ title: state.message, tone: "success" });
    else if (state.status === "error" && state.message)
      emitToast({ title: errorTitle, description: state.message, tone: "error" });
  }, [state, errorTitle]);
}

/** Lista que se muestra UNA vez tras emitir credenciales. */
function IssuedList({ issued, printHref }: { issued: IssuedCredentialView[]; printHref: string }) {
  const withPassword = issued.filter((i) => i.temporaryPassword);
  if (issued.length === 0) return null;
  return (
    <div className="grid gap-2 rounded-control border border-green-solid/40 bg-green-l/45 p-3" role="status">
      <p className="flex items-center gap-2 text-sm font-extrabold text-green-solid">
        <KeyRound className="size-4" aria-hidden /> {withPassword.length} contraseñas temporales nuevas
      </p>
      <ul className="grid max-h-64 gap-1 overflow-y-auto text-xs">
        {issued.slice(0, 60).map((item) => (
          <li
            key={item.userId}
            className="grid gap-0.5 rounded-control bg-white px-3 py-1.5 text-navy sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-3"
          >
            <span className="truncate font-bold">{item.fullName}</span>
            <code>{item.username}</code>
            <code className="font-black text-cobalt">{item.temporaryPassword ?? "conserva su contraseña"}</code>
          </li>
        ))}
      </ul>
      {issued.length > 60 && <p className="text-xs text-ink-2">…y {issued.length - 60} más en las fichas.</p>}
      <a href={printHref} className={pillButtonClass({ variant: "navy", size: "sm" })}>
        Imprimir fichas
      </a>
    </div>
  );
}

/** «Aprobar y dar acceso» a las cuentas creadas al matricular (con los filtros vigentes). */
export function ApproveAllForm({
  fields,
  count,
  printHref,
}: {
  fields: FilterFields;
  count: number;
  printHref: string;
}) {
  const [state, action, pending] = useActionState(generateCredentialsAction, INITIAL);
  useResultToast(state, "No pudimos aprobar las cuentas");
  return (
    <div className="grid gap-3">
      <form action={action}>
        <HiddenFilters fields={fields} />
        <input type="hidden" name="modo" value="aprobar" />
        <button type="submit" disabled={pending} className={pillButtonClass({ variant: "purple", size: "sm" })}>
          <ShieldCheck aria-hidden />
          {pending ? "Aprobando…" : `Aprobar y dar acceso (${count})`}
        </button>
      </form>
      {state.status === "success" && state.issued && <IssuedList issued={state.issued} printHref={printHref} />}
    </div>
  );
}

/** «Generar credenciales» para quienes aún no tienen usuario. */
export function GenerateMissingForm({ fields, printHref }: { fields: FilterFields; printHref: string }) {
  const [state, action, pending] = useActionState(generateCredentialsAction, INITIAL);
  useResultToast(state, "No pudimos generar las credenciales");
  return (
    <div className="grid gap-3">
      <form
        action={action}
        onSubmit={(event) => {
          if (!window.confirm("Se crearán usuario y contraseña temporal para quienes aún no tienen. ¿Continuar?")) {
            event.preventDefault();
          }
        }}
      >
        <HiddenFilters fields={fields} />
        <input type="hidden" name="modo" value="generar" />
        <button type="submit" disabled={pending} className={pillButtonClass({ variant: "outline", size: "sm" })}>
          <UserPlus aria-hidden />
          {pending ? "Generando…" : "Generar credenciales"}
        </button>
      </form>
      {state.status === "success" && state.issued && state.issued.length > 0 && (
        <IssuedList issued={state.issued} printHref={printHref} />
      )}
    </div>
  );
}

/** Acción por fila: aprobar el acceso o restablecer la contraseña temporal. */
export function CredentialRowAction({
  userId,
  fullName,
  awaiting,
}: {
  userId: string;
  fullName: string;
  awaiting: boolean;
}) {
  const [state, action, pending] = useActionState(resetCredentialAction, INITIAL);
  useResultToast(state, awaiting ? "No pudimos aprobar el acceso" : "No pudimos restablecer la contraseña");
  const issued = state.status === "success" ? state.issued?.[0] : undefined;

  return (
    <div className="grid justify-items-end gap-1.5">
      <form
        action={action}
        onSubmit={(event) => {
          if (
            !awaiting &&
            !window.confirm(
              `¿Restablecer la contraseña de ${fullName}? La actual dejará de funcionar y se cerrarán sus sesiones.`,
            )
          ) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="userId" value={userId} />
        <button
          type="submit"
          disabled={pending}
          className={pillButtonClass({ variant: awaiting ? "purple" : "outline", size: "sm" })}
          aria-label={`${awaiting ? "Aprobar acceso de" : "Restablecer contraseña de"} ${fullName}`}
        >
          {awaiting ? <ShieldCheck aria-hidden /> : <RotateCcw aria-hidden />}
          {pending ? "Procesando…" : awaiting ? "Aprobar acceso" : "Restablecer"}
        </button>
      </form>
      {issued?.temporaryPassword && (
        <p className="rounded-control bg-green-l/60 px-2 py-1 text-xs text-navy" role="status">
          Nueva: <code className="font-black text-cobalt">{issued.temporaryPassword}</code>
        </p>
      )}
    </div>
  );
}

/**
 * Imprime las fichas y marca como «Entregada» las credenciales con contraseña
 * temporal vigente (si la impresión se cancela, Secretaría puede reimprimir).
 */
export function PrintCardsButton({ userIds }: { userIds: string[] }) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={pillButtonClass({ variant: "navy", size: "sm" })}
      onClick={() => {
        startTransition(async () => {
          if (userIds.length > 0) {
            try {
              const { marked } = await markCredentialsDeliveredAction(userIds);
              if (marked > 0) emitToast({ title: `${marked} fichas marcadas como entregadas.`, tone: "success" });
            } catch {
              emitToast({ title: "No pudimos marcar las fichas como entregadas.", tone: "error" });
            }
          }
          window.print();
        });
      }}
    >
      <Printer aria-hidden />
      {pending ? "Preparando…" : "Imprimir fichas"}
    </button>
  );
}

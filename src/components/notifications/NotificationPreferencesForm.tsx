"use client";

import { CheckCircle2, Lock } from "lucide-react";
import { useActionState, useId } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import {
  updateNotificationPreferencesAction,
  updatePreferencesByLinkAction,
  type NotificationActionState,
} from "@/modules/core/notifications/actions";
import { NOTIFICATION_CATEGORY_META } from "@/modules/core/notifications/categories";
import type { PreferenceItem } from "@/modules/core/notifications/queries";

const INITIAL: NotificationActionState = { status: "idle" };

/**
 * Casillas por categoría de aviso. Las obligatorias se muestran bloqueadas y marcadas.
 * Con `token` guarda desde el enlace personal del correo (sin sesión).
 */
export function NotificationPreferencesForm({ items, token }: { items: PreferenceItem[]; token?: string }) {
  const [state, action, pending] = useActionState(
    token ? updatePreferencesByLinkAction : updateNotificationPreferencesAction,
    INITIAL,
  );
  const id = useId();

  return (
    <form action={action} className="grid gap-4">
      {token && <input type="hidden" name="token" value={token} />}
      <fieldset className="grid gap-2.5">
        <legend className="sr-only">Avisos que quiero recibir por correo</legend>
        {items.map((item) => {
          const meta = NOTIFICATION_CATEGORY_META[item.category];
          const inputId = `${id}-${item.category}`;
          const helpId = `${inputId}-help`;
          return (
            <div
              key={item.category}
              className="flex items-start gap-3 rounded-control border border-line-2 bg-white p-3.5"
            >
              <input
                id={inputId}
                name={item.category}
                type="checkbox"
                defaultChecked={item.emailEnabled}
                disabled={!item.optional}
                aria-describedby={helpId}
                className="mt-0.5 size-5 shrink-0 accent-navy disabled:opacity-70"
              />
              <div className="grid gap-0.5">
                <label htmlFor={inputId} className="flex items-center gap-1.5 text-sm font-bold text-navy">
                  {meta.label}
                  {!item.optional && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted">
                      <Lock className="size-3" aria-hidden /> Siempre activo
                    </span>
                  )}
                </label>
                <p id={helpId} className="text-sm text-muted">
                  {meta.description}
                </p>
              </div>
            </div>
          );
        })}
      </fieldset>

      {state.status === "error" && state.message && (
        <p role="alert" className="text-sm font-semibold text-red-solid">
          {state.message}
        </p>
      )}
      {state.status === "success" && state.message && (
        <p role="status" className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-solid">
          <CheckCircle2 className="size-4" aria-hidden />
          {state.message}
        </p>
      )}

      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={pillButtonClass({ variant: "navy", size: "sm" })}>
          {pending ? "Guardando…" : "Guardar preferencias"}
        </button>
      </div>
    </form>
  );
}

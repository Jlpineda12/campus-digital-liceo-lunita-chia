"use client";

import { RotateCw } from "lucide-react";
import { useActionState } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import {
  retryFailedDeliveriesAction,
  type NotificationActionState,
} from "@/modules/core/notifications/actions";

const INITIAL: NotificationActionState = { status: "idle" };

export function RetryDeliveriesButton({ disabled }: { disabled: boolean }) {
  const [state, action, pending] = useActionState(retryFailedDeliveriesAction, INITIAL);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        disabled={disabled || pending}
        className={pillButtonClass({ variant: "outline", size: "sm" })}
      >
        <RotateCw aria-hidden /> {pending ? "Reintentando…" : "Reintentar fallidos"}
      </button>
      {state.message && (
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={`text-sm font-semibold ${state.status === "error" ? "text-red-solid" : "text-green-solid"}`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

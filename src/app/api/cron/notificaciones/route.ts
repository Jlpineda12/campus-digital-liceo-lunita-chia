import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { can } from "@/modules/core/auth/permissions";
import { getSession } from "@/modules/core/auth/session";
import { retryPendingDeliveries, sendDueTaskReminders } from "@/modules/core/notifications/dispatch";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function sameSecret(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Tarea programada diaria (Vercel Cron, `vercel.json`):
 * 1. Recordatorio a acudientes de tareas que vencen en las próximas 30 h sin entrega.
 * 2. Reintento de correos fallidos o que quedaron en cola.
 *
 * Acceso: cabecera `Authorization: Bearer $CRON_SECRET` (la envía Vercel) o una
 * sesión con permiso `notifications.log` para ejecutarla a mano.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  const bySecret = Boolean(secret) && sameSecret(header, `Bearer ${secret}`);
  if (!bySecret) {
    const session = await getSession();
    if (!session) return new NextResponse("No autenticado.", { status: 401 });
    if (!can(session.user.role, "notifications.log")) return new NextResponse("No autorizado.", { status: 403 });
  }

  const reminders = await sendDueTaskReminders();
  const retries = await retryPendingDeliveries();
  return NextResponse.json(
    { reminders, retries },
    { headers: { "Cache-Control": "no-store" } },
  );
}

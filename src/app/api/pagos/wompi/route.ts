import { NextResponse, type NextRequest } from "next/server";
import { getWompiConfig } from "@/modules/siga/cartera/payment-settings";
import { applyWompiTransaction } from "@/modules/siga/cartera/online-payments";
import { verifyWompiEvent } from "@/modules/siga/cartera/wompi";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 64 * 1024;

/**
 * Eventos de Wompi (`transaction.updated`). Seguridad:
 * - Solo se procesa si la firma SHA256 con el secreto de eventos coincide.
 * - El abono ocurre solo si referencia, monto y moneda coinciden con la
 *   intención creada por el Campus (`applyWompiTransaction`).
 * - Idempotente: Wompi reintenta y el mismo evento no abona dos veces.
 * Responde 200 a todo evento con firma válida (aunque no aplique), para que
 * la pasarela no reintente indefinidamente.
 */
export async function POST(req: NextRequest) {
  const cfg = getWompiConfig();
  if (!cfg) return new NextResponse("Pasarela no configurada.", { status: 503 });

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return new NextResponse("Cuerpo demasiado grande.", { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse("JSON inválido.", { status: 400 });
  }

  const verified = verifyWompiEvent(body, req.headers.get("x-event-checksum"), cfg.eventsSecret);
  if (!verified.ok) return new NextResponse("Firma inválida.", { status: 401 });

  const { event } = verified;
  if (event.event === "transaction.updated" && event.data.transaction) {
    await applyWompiTransaction(event.data.transaction, "event");
  }
  return NextResponse.json({ received: true });
}

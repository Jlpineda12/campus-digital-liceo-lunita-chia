/**
 * Pasarela Wompi (Grupo Bancolombia): PSE, Nequi, botón Bancolombia y tarjeta.
 * Archivo puro (sin `server-only`) para poder probar las firmas; los secretos
 * solo se leen en `online-payments.ts`, que sí es exclusivo del servidor.
 *
 * Referencias (docs.wompi.co, Colombia):
 * - Firma de integridad del Web Checkout: SHA256(referencia + montoEnCentavos +
 *   moneda + [fechaExpiración] + secretoDeIntegridad), en hexadecimal.
 * - Eventos: SHA256(valores de `signature.properties` en orden + `timestamp` +
 *   secretoDeEventos). Llega en `signature.checksum` y en `X-Event-Checksum`.
 * - La redirección del checkout NO prueba el pago: se confirma con el evento
 *   firmado o consultando la transacción con la llave privada.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { PaymentChannel } from "@/db/schema/matriculas";

export const WOMPI_CHECKOUT_URL = "https://checkout.wompi.co/p/";

export type WompiTxStatus = "PENDING" | "APPROVED" | "DECLINED" | "VOIDED" | "ERROR";
export const WOMPI_FINAL_STATUSES: readonly WompiTxStatus[] = ["APPROVED", "DECLINED", "VOIDED", "ERROR"];

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function integritySignature(input: {
  reference: string;
  amountInCents: number;
  currency: "COP";
  integritySecret: string;
  expirationTime?: string;
}): string {
  return sha256Hex(
    `${input.reference}${input.amountInCents}${input.currency}${input.expirationTime ?? ""}${input.integritySecret}`,
  );
}

export function buildCheckoutUrl(input: {
  publicKey: string;
  reference: string;
  amountInCents: number;
  signature: string;
  redirectUrl: string;
  expirationTime?: string;
  customerEmail?: string;
  customerName?: string;
}): string {
  const params = new URLSearchParams({
    "public-key": input.publicKey,
    currency: "COP",
    "amount-in-cents": String(input.amountInCents),
    reference: input.reference,
    "signature:integrity": input.signature,
    "redirect-url": input.redirectUrl,
  });
  if (input.expirationTime) params.set("expiration-time", input.expirationTime);
  if (input.customerEmail) params.set("customer-data:email", input.customerEmail);
  if (input.customerName) params.set("customer-data:full-name", input.customerName);
  return `${WOMPI_CHECKOUT_URL}?${params.toString()}`;
}

export interface WompiTransaction {
  id: string;
  reference: string;
  amount_in_cents: number;
  currency: string;
  status: WompiTxStatus;
  payment_method_type?: string;
}

export interface WompiEvent {
  event: string;
  data: { transaction?: WompiTransaction } & Record<string, unknown>;
  sent_at?: string;
  timestamp: number;
  signature: { properties: string[]; checksum: string };
}

/** Lee `transaction.amount_in_cents` dentro de `data` (rutas con puntos). */
function readPath(data: unknown, path: string): string {
  let cur: unknown = data;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return "";
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur === undefined || cur === null ? "" : String(cur);
}

export function eventChecksum(
  event: { data: unknown; timestamp: number; signature: { properties: string[] } },
  eventsSecret: string,
): string {
  const values = event.signature.properties.map((p) => readPath(event.data, p)).join("");
  return sha256Hex(`${values}${event.timestamp}${eventsSecret}`);
}

function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a.toLowerCase(), "utf8");
  const y = Buffer.from(b.toLowerCase(), "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Valida la forma del evento y su firma. Devuelve la transacción solo si la
 * firma coincide (comparación en tiempo constante).
 */
export function verifyWompiEvent(
  body: unknown,
  headerChecksum: string | null,
  eventsSecret: string,
): { ok: true; event: WompiEvent } | { ok: false; reason: string } {
  if (!eventsSecret) return { ok: false, reason: "Secreto de eventos no configurado." };
  if (!body || typeof body !== "object") return { ok: false, reason: "Cuerpo inválido." };
  const e = body as Partial<WompiEvent>;
  if (
    typeof e.event !== "string" ||
    !e.data ||
    typeof e.timestamp !== "number" ||
    !e.signature ||
    !Array.isArray(e.signature.properties) ||
    e.signature.properties.length === 0 ||
    e.signature.properties.length > 20 ||
    !e.signature.properties.every((p) => typeof p === "string" && /^[a-z_.]+$/i.test(p)) ||
    typeof e.signature.checksum !== "string"
  ) {
    return { ok: false, reason: "Evento con formato inesperado." };
  }
  const event = e as WompiEvent;
  const expected = eventChecksum(event, eventsSecret);
  const provided = headerChecksum?.trim() || event.signature.checksum;
  if (!/^[0-9a-f]{64}$/i.test(provided) || !safeEqualHex(expected, provided)) {
    return { ok: false, reason: "Firma inválida." };
  }
  if (headerChecksum && !safeEqualHex(headerChecksum.trim(), event.signature.checksum)) {
    return { ok: false, reason: "La firma de la cabecera no coincide con la del cuerpo." };
  }
  return { ok: true, event };
}

/** Medio usado en la pasarela → canal de cartera. */
export function channelForWompiMethod(method: string | undefined | null): PaymentChannel {
  switch ((method ?? "").toUpperCase()) {
    case "PSE":
      return "PSE";
    case "NEQUI":
      return "NEQUI";
    case "DAVIPLATA":
      return "DAVIPLATA";
    case "CARD":
      return "CARD";
    default:
      return "BANK_TRANSFER";
  }
}

/**
 * Decide si una transacción aprobada se puede abonar: la referencia, el monto
 * exacto y la moneda deben coincidir con lo que el Campus pidió cobrar.
 */
export function checkApprovedTransaction(
  tx: Pick<WompiTransaction, "reference" | "amount_in_cents" | "currency" | "status">,
  expected: { reference: string; amountCop: number },
): { ok: true } | { ok: false; anomaly: string } {
  if (tx.status !== "APPROVED") return { ok: false, anomaly: `Estado ${tx.status}` };
  if (tx.reference !== expected.reference) return { ok: false, anomaly: "La referencia no coincide." };
  if (tx.currency !== "COP") return { ok: false, anomaly: `Moneda inesperada (${tx.currency}).` };
  if (tx.amount_in_cents !== expected.amountCop * 100) {
    return {
      ok: false,
      anomaly: `Monto distinto: la pasarela reporta ${tx.amount_in_cents / 100} y se esperaba ${expected.amountCop}.`,
    };
  }
  return { ok: true };
}

/**
 * Qué hacer con un evento según el estado que ya tenemos guardado. Los eventos
 * se reenvían y pueden llegar en desorden, así que el estado nunca retrocede:
 * - PENDING (nuestro): se procesa cualquier novedad.
 * - APPROVED (nuestro): es definitivo; solo una ANULACIÓN se marca para revisar.
 * - Rechazado/anulado/error: se ignora un PENDING viejo o el mismo estado.
 */
export function decideWompiTransition(
  current: WompiTxStatus,
  incoming: WompiTxStatus,
): "process" | "ignore" | "flag_void" {
  if (current === "PENDING") return "process";
  if (current === "APPROVED") return incoming === "VOIDED" ? "flag_void" : "ignore";
  if (incoming === "PENDING" || incoming === current) return "ignore";
  return "process";
}

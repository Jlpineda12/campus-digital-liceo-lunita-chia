/**
 * Canales de pago. Archivo puro (sin Drizzle) para que los componentes de cliente
 * puedan usarlo sin arrastrar el ORM al navegador; el esquema lo reutiliza para el enum.
 */
export const PAYMENT_CHANNELS = [
  "NEQUI",
  "DAVIPLATA",
  "BRE_B",
  "PSE",
  "BANK_TRANSFER",
  "CASH_OFFICE",
  "CARD",
] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];

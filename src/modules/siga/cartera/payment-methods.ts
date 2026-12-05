/**
 * Medios de recaudo del colegio (archivo puro: servidor, pantallas y pruebas).
 *
 * - Llave Bre-B (sistema de pagos inmediatos del Banco de la República): la
 *   familia paga desde la app de cualquier banco o billetera a la llave del
 *   colegio. No hay confirmación automática → la familia reporta y Secretaría
 *   coteja con el extracto.
 * - Nequi / transferencia: igual que Bre-B (reporte + verificación).
 * - PSE en línea (pasarela Wompi): confirmación automática y firmada.
 */
import type { PaymentChannel } from "@/db/schema/matriculas";

export const BRE_B_KEY_TYPES = ["CELULAR", "CORREO", "DOCUMENTO", "ALFANUMERICA", "COMERCIO"] as const;
export type BreBKeyType = (typeof BRE_B_KEY_TYPES)[number];

export const BRE_B_KEY_LABELS: Record<BreBKeyType, string> = {
  CELULAR: "Número de celular",
  CORREO: "Correo electrónico",
  DOCUMENTO: "Documento / NIT",
  ALFANUMERICA: "Llave alfanumérica (@)",
  COMERCIO: "Código de comercio",
};

export function normalizeBreBKey(type: BreBKeyType, raw: string): string {
  const v = raw.trim();
  if (type === "CELULAR" || type === "DOCUMENTO" || type === "COMERCIO") return v.replace(/[\s.\-]/g, "");
  if (type === "CORREO" || type === "ALFANUMERICA") return v.toLowerCase();
  return v;
}

/** Valida el formato de la llave (el banco del colegio es quien la registra). */
export function validateBreBKey(type: BreBKeyType, value: string): string | null {
  const v = normalizeBreBKey(type, value);
  switch (type) {
    case "CELULAR":
      return /^3\d{9}$/.test(v) ? null : "El celular debe tener 10 dígitos y empezar por 3.";
    case "CORREO":
      return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v) && v.length <= 92 ? null : "Correo de la llave inválido.";
    case "DOCUMENTO":
      return /^\d{5,15}$/.test(v) ? null : "Escribe solo los dígitos del documento o NIT (sin dígito de verificación).";
    case "ALFANUMERICA":
      return /^@[a-z0-9]{3,20}$/.test(v) ? null : "La llave alfanumérica empieza por @ y tiene de 3 a 20 letras o números.";
    case "COMERCIO":
      return /^[a-z0-9]{4,20}$/i.test(v) ? null : "Código de comercio inválido.";
  }
}

/** Canales que la familia puede reportar a mano (PSE/tarjeta se confirman solos). */
export const REPORTABLE_CHANNELS = ["BRE_B", "NEQUI", "DAVIPLATA", "BANK_TRANSFER"] as const satisfies readonly PaymentChannel[];
export type ReportableChannel = (typeof REPORTABLE_CHANNELS)[number];

export const MONTH_CODES: Record<number, string> = {
  0: "MAT",
  2: "FEB",
  3: "MAR",
  4: "ABR",
  5: "MAY",
  6: "JUN",
  7: "JUL",
  8: "AGO",
  9: "SEP",
  10: "OCT",
  11: "NOV",
};

/**
 * Referencia corta que la familia escribe en la descripción de la transferencia
 * (no revela nombre ni documento del menor). Ej.: PEN-MAR-3FA2C1.
 */
export function chargeReference(enrollmentId: string, billingMonth: number): string {
  const code = enrollmentId.replace(/-/g, "").slice(0, 6).toUpperCase();
  return billingMonth === 0 ? `MAT-${code}` : `PEN-${MONTH_CODES[billingMonth] ?? "OTR"}-${code}`;
}

/** Referencia única de una transacción en línea. Ej.: LUN-2027-9F3A1C2B. */
export function onlineReference(year: number, hex8: string): string {
  return `LUN-${year}-${hex8.toUpperCase()}`;
}

/** Referencia escrita por la familia: letras, números, guion y espacio. */
export function normalizeReportReference(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[^A-Za-z0-9\- ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, 40);
}

export interface PaymentSettingsView {
  breBKeyType: string;
  breBKey: string;
  nequiNumber: string;
  bankName: string;
  bankAccountType: string;
  bankAccountNumber: string;
  accountHolder: string;
  holderNit: string;
  tuitionDueDay: number;
  instructions: string;
}

export interface FamilyPaymentOptions {
  breB: { keyType: string; key: string; holder: string } | null;
  nequi: { number: string; holder: string } | null;
  bank: { name: string; type: string; number: string; holder: string; nit: string } | null;
  pse: boolean;
  instructions: string;
}

export function familyPaymentOptions(s: PaymentSettingsView, pseEnabled: boolean): FamilyPaymentOptions {
  const holder = s.accountHolder || "Liceo Lunita de Chía";
  return {
    breB: s.breBKey ? { keyType: s.breBKeyType, key: s.breBKey, holder } : null,
    nequi: s.nequiNumber ? { number: s.nequiNumber, holder } : null,
    bank:
      s.bankName && s.bankAccountNumber
        ? { name: s.bankName, type: s.bankAccountType, number: s.bankAccountNumber, holder, nit: s.holderNit }
        : null,
    pse: pseEnabled,
    instructions: s.instructions,
  };
}

const copFormat = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

/**
 * Recordatorio respetuoso de pensión (WhatsApp/correo). Por norma del MEN, la
 * falta de pago no puede usarse para excluir al estudiante de clases ni de
 * evaluaciones: el mensaje solo informa y ofrece los medios de pago.
 */
export function buildPaymentReminder(input: {
  guardianFirstName: string;
  studentFirstName: string;
  concept: string;
  pendingCop: number;
  dueDate: string;
  overdue: boolean;
  reference: string;
  options: FamilyPaymentOptions;
  portalUrl: string;
}): string {
  const lines = [
    `Hola ${input.guardianFirstName}, te saludamos del Liceo Lunita de Chía.`,
    input.overdue
      ? `Te recordamos que la ${input.concept} de ${input.studentFirstName} (${copFormat.format(input.pendingCop)}) venció el ${input.dueDate}.`
      : `Te recordamos que la ${input.concept} de ${input.studentFirstName} (${copFormat.format(input.pendingCop)}) vence el ${input.dueDate}.`,
    "",
    "Puedes pagar así:",
  ];
  if (input.options.pse) lines.push(`• PSE en línea desde el Campus: ${input.portalUrl}`);
  if (input.options.breB) lines.push(`• Llave Bre-B: ${input.options.breB.key} (${input.options.breB.holder})`);
  if (input.options.nequi) lines.push(`• Nequi: ${input.options.nequi.number}`);
  if (input.options.bank) {
    lines.push(`• ${input.options.bank.name} ${input.options.bank.type} ${input.options.bank.number}`);
  }
  lines.push(
    "",
    `Referencia de pago: ${input.reference}`,
    `Si pagas por llave, Nequi o transferencia, reporta el comprobante en ${input.portalUrl} para abonarlo a tu estado de cuenta.`,
    "Si ya pagaste, ignora este mensaje. ¡Gracias!",
  );
  return lines.join("\n");
}

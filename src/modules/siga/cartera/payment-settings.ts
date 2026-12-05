import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { paymentSettings, users } from "@/db/schema";
import { familyPaymentOptions, type FamilyPaymentOptions, type PaymentSettingsView } from "./payment-methods";

const EMPTY: PaymentSettingsView = {
  breBKeyType: "",
  breBKey: "",
  nequiNumber: "",
  bankName: "",
  bankAccountType: "",
  bankAccountNumber: "",
  accountHolder: "",
  holderNit: "",
  tuitionDueDay: 10,
  instructions: "",
};

export interface PaymentSettingsAdminView extends PaymentSettingsView {
  updatedAt: Date | null;
  updatedByName: string | null;
}

export const getPaymentSettings = cache(async (): Promise<PaymentSettingsAdminView> => {
  const [row] = await db
    .select({
      breBKeyType: paymentSettings.breBKeyType,
      breBKey: paymentSettings.breBKey,
      nequiNumber: paymentSettings.nequiNumber,
      bankName: paymentSettings.bankName,
      bankAccountType: paymentSettings.bankAccountType,
      bankAccountNumber: paymentSettings.bankAccountNumber,
      accountHolder: paymentSettings.accountHolder,
      holderNit: paymentSettings.holderNit,
      tuitionDueDay: paymentSettings.tuitionDueDay,
      instructions: paymentSettings.instructions,
      updatedAt: paymentSettings.updatedAt,
      updatedByFirst: users.firstName,
      updatedByLast: users.lastName,
    })
    .from(paymentSettings)
    .leftJoin(users, eq(users.id, paymentSettings.updatedBy))
    .where(eq(paymentSettings.id, 1))
    .limit(1);
  if (!row) return { ...EMPTY, updatedAt: null, updatedByName: null };
  const { updatedByFirst, updatedByLast, ...rest } = row;
  return { ...rest, updatedByName: updatedByFirst ? `${updatedByFirst} ${updatedByLast ?? ""}`.trim() : null };
});

/* ------------------------------ Pasarela Wompi ----------------------------- */

export interface WompiConfig {
  publicKey: string;
  privateKey: string;
  integritySecret: string;
  eventsSecret: string;
  apiBase: string;
  isSandbox: boolean;
}

/**
 * Llaves de la pasarela: SOLO variables de entorno del servidor (nunca en la
 * base de datos ni en el navegador, salvo la llave pública). Si falta alguna,
 * PSE queda deshabilitado.
 */
export function getWompiConfig(): WompiConfig | null {
  const publicKey = process.env.WOMPI_PUBLIC_KEY?.trim() ?? "";
  const privateKey = process.env.WOMPI_PRIVATE_KEY?.trim() ?? "";
  const integritySecret = process.env.WOMPI_INTEGRITY_SECRET?.trim() ?? "";
  const eventsSecret = process.env.WOMPI_EVENTS_SECRET?.trim() ?? "";
  if (!publicKey || !privateKey || !integritySecret || !eventsSecret) return null;
  const isSandbox = publicKey.startsWith("pub_test_");
  // En producción nunca se aceptan llaves de prueba (y viceversa no aplica).
  if (process.env.NODE_ENV === "production" && isSandbox && process.env.WOMPI_ALLOW_SANDBOX !== "true") return null;
  return {
    publicKey,
    privateKey,
    integritySecret,
    eventsSecret,
    apiBase: isSandbox ? "https://sandbox.wompi.co/v1" : "https://production.wompi.co/v1",
    isSandbox,
  };
}

export function getPseStatus(): { enabled: boolean; sandbox: boolean } {
  const cfg = getWompiConfig();
  return { enabled: Boolean(cfg), sandbox: Boolean(cfg?.isSandbox) };
}

/** URL pública del Campus (nunca desde la cabecera Host en producción). */
export function appBaseUrl(): string | null {
  const configured = process.env.APP_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercelHost) return `https://${vercelHost.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  if (process.env.NODE_ENV === "production") return null;
  return "http://localhost:3000";
}

export async function getFamilyPaymentOptions(): Promise<FamilyPaymentOptions> {
  const settings = await getPaymentSettings();
  return familyPaymentOptions(settings, getPseStatus().enabled);
}

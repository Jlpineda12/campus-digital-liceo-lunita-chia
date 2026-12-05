"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { paymentSettings } from "@/db/schema";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { getMfaState, verifyUserMfa } from "@/modules/core/auth/mfa";
import { can } from "@/modules/core/auth/permissions";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { MFA_POLICY } from "@/modules/core/security/throttle";
import { sanitizeAulaText } from "@/modules/aula/sanitize";
import { BRE_B_KEY_TYPES, normalizeBreBKey, validateBreBKey } from "./payment-methods";

export interface SettingsActionState {
  status: "idle" | "success" | "error";
  message?: string;
}

const text = (max: number) => z.string().trim().max(max);

const schema = z.object({
  breBKeyType: z.union([z.enum(BRE_B_KEY_TYPES), z.literal("")]),
  breBKey: text(92),
  nequiNumber: z.union([z.string().regex(/^3\d{9}$/, "El número Nequi debe tener 10 dígitos y empezar por 3."), z.literal("")]),
  bankName: text(60),
  bankAccountType: z.union([z.enum(["Ahorros", "Corriente"]), z.literal("")]),
  bankAccountNumber: z.union([z.string().regex(/^\d{6,20}$/, "La cuenta bancaria debe tener solo dígitos."), z.literal("")]),
  accountHolder: text(100),
  holderNit: z.union([z.string().regex(/^\d{6,12}(-\d)?$/, "NIT inválido (ej. 900123456-7)."), z.literal("")]),
  tuitionDueDay: z.coerce.number().int().min(1).max(28),
  instructions: text(400),
});

/**
 * Cambia los datos donde las familias consignan. Es la acción más sensible del
 * módulo (desviar la llave = desviar el dinero): exige rol de Tesorería,
 * confirmación escrita y deja en la bitácora el antes y el después.
 */
export async function savePaymentSettingsAction(
  _prev: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "billing.manage")) {
    return { status: "error", message: "Solo Tesorería / Rectoría puede cambiar los medios de pago." };
  }

  const digits = (k: string) => (formText(formData, k) ?? "").replace(/[\s.]/g, "");
  const parsed = schema.safeParse({
    breBKeyType: formText(formData, "breBKeyType") ?? "",
    breBKey: formText(formData, "breBKey") ?? "",
    nequiNumber: digits("nequiNumber"),
    bankName: sanitizeAulaText(formText(formData, "bankName") ?? ""),
    bankAccountType: formText(formData, "bankAccountType") ?? "",
    bankAccountNumber: digits("bankAccountNumber").replace(/-/g, ""),
    accountHolder: sanitizeAulaText(formText(formData, "accountHolder") ?? ""),
    holderNit: digits("holderNit"),
    tuitionDueDay: formText(formData, "tuitionDueDay") ?? "10",
    instructions: sanitizeAulaText(formText(formData, "instructions") ?? ""),
  });
  if ((formText(formData, "confirm") ?? "").trim().toUpperCase() !== "CONFIRMAR") {
    return { status: "error", message: "Escribe CONFIRMAR para guardar los datos de recaudo." };
  }
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa los datos." };
  }
  // Re-autenticación (step-up): cambiar la cuenta donde consignan las familias
  // exige el código actual del autenticador, aunque la sesión ya esté abierta.
  // Así un computador desatendido o una sesión robada no basta para desviar pagos.
  if ((await getMfaState(actor.id)).enabled) {
    const { ip } = await getRequestMeta();
    const throttle = await checkThrottle({ action: "MFA_LOGIN_FAILED", entityType: "mfa", entityId: actor.id, ip, policy: MFA_POLICY });
    if (throttle.blocked) return { status: "error", message: "Demasiados códigos incorrectos. Espera 15 minutos." };
    const check = await verifyUserMfa(actor.id, formText(formData, "mfaCode") ?? "");
    if (!check.ok) {
      await recordAudit({ actorUserId: actor.id, action: "MFA_LOGIN_FAILED", entityType: "mfa", entityId: actor.id, after: { where: "medios-de-pago" }, ipAddress: ip });
      return { status: "error", message: "Escribe el código actual de tu autenticador para guardar los medios de pago." };
    }
  }
  const input = parsed.data;

  let breBKey = "";
  if (input.breBKeyType) {
    const err = validateBreBKey(input.breBKeyType, input.breBKey);
    if (err) return { status: "error", message: err };
    breBKey = normalizeBreBKey(input.breBKeyType, input.breBKey);
  } else if (input.breBKey) {
    return { status: "error", message: "Selecciona el tipo de llave Bre-B." };
  }
  if (input.bankAccountNumber && (!input.bankName || !input.bankAccountType)) {
    return { status: "error", message: "Completa banco y tipo de cuenta." };
  }

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(paymentSettings).where(eq(paymentSettings.id, 1)).limit(1);
    const values = { ...input, breBKey, updatedBy: actor.id, updatedAt: new Date() };
    await tx.insert(paymentSettings).values({ id: 1, ...values }).onConflictDoUpdate({
      target: paymentSettings.id,
      set: values,
    });
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "PAYMENT_SETTINGS_UPDATED",
        entityType: "payment_settings",
        entityId: "1",
        before: before
          ? {
              breBKeyType: before.breBKeyType,
              breBKey: before.breBKey,
              nequiNumber: before.nequiNumber,
              bankName: before.bankName,
              bankAccountNumber: before.bankAccountNumber,
              accountHolder: before.accountHolder,
              holderNit: before.holderNit,
              tuitionDueDay: before.tuitionDueDay,
            }
          : null,
        after: {
          breBKeyType: input.breBKeyType,
          breBKey,
          nequiNumber: input.nequiNumber,
          bankName: input.bankName,
          bankAccountNumber: input.bankAccountNumber,
          accountHolder: input.accountHolder,
          holderNit: input.holderNit,
          tuitionDueDay: input.tuitionDueDay,
        },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  return { status: "success", message: "Medios de pago actualizados. El cambio quedó en la bitácora." };
}

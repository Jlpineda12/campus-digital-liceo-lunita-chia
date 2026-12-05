import type { Role } from "./roles";

/**
 * Política del autenticador (TOTP). Archivo puro.
 *
 * - ADMIN (Secretaría / Tesorería) maneja cartera, cuentas de recaudo y
 *   usuarios: el autenticador es OBLIGATORIO.
 * - Docentes y Coordinación pueden activarlo de forma opcional.
 * - Estudiantes no (son menores y la familia comparte su cuenta).
 *
 * La obligación se aplica siempre en producción; en desarrollo solo con
 * `MFA_ENFORCEMENT=on` para no frenar las demos locales.
 */
export const MFA_REQUIRED_ROLES: readonly Role[] = ["ADMIN"];
export const MFA_ALLOWED_ROLES: readonly Role[] = ["ADMIN", "COORDINATOR", "TEACHER"];

export function canUseMfa(role: Role): boolean {
  return MFA_ALLOWED_ROLES.includes(role);
}

export function isMfaEnforced(env: { NODE_ENV?: string; MFA_ENFORCEMENT?: string } = process.env): boolean {
  if (env.MFA_ENFORCEMENT === "off" && env.NODE_ENV !== "production") return false;
  return env.NODE_ENV === "production" || env.MFA_ENFORCEMENT === "on";
}

export function mfaRequiredFor(
  role: Role,
  env: { NODE_ENV?: string; MFA_ENFORCEMENT?: string } = process.env,
): boolean {
  return MFA_REQUIRED_ROLES.includes(role) && isMfaEnforced(env);
}

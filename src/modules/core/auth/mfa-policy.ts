import type { Role } from "./roles";

/**
 * Política del segundo paso al ingresar. Archivo puro.
 *
 * - ADMIN (Secretaría / Tesorería) maneja cartera, cuentas de recaudo y
 *   usuarios: el segundo paso es OBLIGATORIO, pero sin instalar nada (huella /
 *   Face ID / PIN del equipo o código al correo; ver `second-factor.ts`).
 * - Docentes y Coordinación pueden activarlo registrando una llave de acceso.
 * - Estudiantes no (son menores y la familia comparte su cuenta).
 * - La app autenticadora (TOTP) queda como opción avanzada para el personal.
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

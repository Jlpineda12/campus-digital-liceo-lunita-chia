/**
 * Política de límite de intentos (REGLAS.md §3.2). Archivo puro: la consulta
 * de conteos vive en `audit/service.ts`.
 *
 * Diseño dual para no permitir bloqueos dirigidos (DoS) ni *password spraying*:
 * - Por IP: frena a quien prueba 1–2 claves contra muchos documentos.
 * - Por cuenta + IP: frena la fuerza bruta contra una cuenta desde un equipo,
 *   sin bloquear al dueño legítimo que entra desde otra red.
 * - Por cuenta (todas las IP, ventana larga): frena ataques distribuidos; el
 *   umbral es alto para que bloquear a alguien exija muchas IP distintas.
 */
export interface ThrottleRule {
  windowMs: number;
  max: number;
}

export interface ThrottlePolicy {
  perIp: ThrottleRule;
  perAccountAndIp: ThrottleRule;
  perAccount: ThrottleRule;
}

const MINUTE = 60 * 1000;

export const LOGIN_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 15 * MINUTE, max: 20 },
  perAccountAndIp: { windowMs: 15 * MINUTE, max: 5 },
  perAccount: { windowMs: 60 * MINUTE, max: 30 },
};

/** Recuperación de clave: evita usar el Campus para inundar buzones. */
export const PASSWORD_RESET_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 15 * MINUTE, max: 10 },
  perAccountAndIp: { windowMs: 15 * MINUTE, max: 3 },
  perAccount: { windowMs: 60 * MINUTE, max: 5 },
};

/** Reportes de pago y pagos en línea: evita inundar a Secretaría o la pasarela. */
export const PAYMENT_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 60 * MINUTE, max: 30 },
  perAccountAndIp: { windowMs: 60 * MINUTE, max: 10 },
  perAccount: { windowMs: 24 * 60 * MINUTE, max: 25 },
};

/**
 * Portal público (radicado + documento): cuenta solo los intentos FALLIDOS,
 * para frenar la enumeración de expedientes sin molestar a la familia que
 * escribe bien sus datos. "Cuenta" = el radicado consultado.
 */
export const PUBLIC_LOOKUP_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 15 * MINUTE, max: 15 },
  perAccountAndIp: { windowMs: 15 * MINUTE, max: 5 },
  perAccount: { windowMs: 60 * MINUTE, max: 20 },
};

/** Subidas al almacenamiento privado desde el portal público: evita llenar el disco. */
export const PUBLIC_UPLOAD_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 60 * MINUTE, max: 60 },
  perAccountAndIp: { windowMs: 60 * MINUTE, max: 40 },
  perAccount: { windowMs: 24 * 60 * MINUTE, max: 60 },
};

/**
 * Envío del código de verificación del portal de pagos al correo del acudiente:
 * evita usar el portal para inundar un buzón. "Cuenta" = el estudiante.
 */
export const PUBLIC_CODE_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 15 * MINUTE, max: 10 },
  perAccountAndIp: { windowMs: 15 * MINUTE, max: 3 },
  perAccount: { windowMs: 60 * MINUTE, max: 6 },
};

/** Envíos del código de verificación al correo del personal (evita inundar el buzón). */
export const EMAIL_2FA_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 15 * MINUTE, max: 20 },
  perAccountAndIp: { windowMs: 15 * MINUTE, max: 6 },
  perAccount: { windowMs: 60 * MINUTE, max: 12 },
};

/** Códigos del autenticador (TOTP) fallidos: 10⁶ combinaciones, pocos intentos. */
export const MFA_POLICY: ThrottlePolicy = {
  perIp: { windowMs: 15 * MINUTE, max: 20 },
  perAccountAndIp: { windowMs: 15 * MINUTE, max: 5 },
  perAccount: { windowMs: 60 * MINUTE, max: 10 },
};

export interface ThrottleCounts {
  /** `null` si la IP es desconocida (sin proxy de confianza): se omiten las reglas por IP. */
  perIp: number | null;
  perAccountAndIp: number | null;
  perAccount: number;
}

export type ThrottleDecision =
  | { blocked: false }
  | { blocked: true; reason: "ip" | "account"; retryAfterMs: number };

export function evaluateThrottle(policy: ThrottlePolicy, counts: ThrottleCounts): ThrottleDecision {
  if (counts.perIp !== null && counts.perIp >= policy.perIp.max) {
    return { blocked: true, reason: "ip", retryAfterMs: policy.perIp.windowMs };
  }
  if (counts.perAccountAndIp !== null && counts.perAccountAndIp >= policy.perAccountAndIp.max) {
    return { blocked: true, reason: "account", retryAfterMs: policy.perAccountAndIp.windowMs };
  }
  if (counts.perAccount >= policy.perAccount.max) {
    return { blocked: true, reason: "account", retryAfterMs: policy.perAccount.windowMs };
  }
  return { blocked: false };
}

/** Ventana más larga de la política (para acotar la consulta). */
export function longestWindow(policy: ThrottlePolicy): number {
  return Math.max(policy.perIp.windowMs, policy.perAccountAndIp.windowMs, policy.perAccount.windowMs);
}

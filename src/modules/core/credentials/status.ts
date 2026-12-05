import type { Tone } from "@/modules/core/auth/roles";

/**
 * Estado de entrega de una credencial. Archivo puro (servidor y cliente).
 *
 * - AWAITING: cuenta creada automáticamente al matricular; Secretaría debe
 *   aprobarla para dar el acceso (aún no tiene contraseña utilizable).
 * - NONE: la cuenta no tiene usuario ni contraseña temporal emitida.
 * - PENDING: Secretaría emitió la credencial y aún no la ha impreso/exportado.
 * - DELIVERED: la ficha ya se imprimió o exportó para entregarla.
 * - ACTIVE: la persona ya ingresó al Campus.
 */
export const CREDENTIAL_STATUSES = ["AWAITING", "NONE", "PENDING", "DELIVERED", "ACTIVE"] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];

export const CREDENTIAL_STATUS_META: Record<CredentialStatus, { label: string; tone: Tone; param: string }> = {
  AWAITING: { label: "Por aprobar", tone: "purple", param: "por-aprobar" },
  NONE: { label: "Sin credenciales", tone: "red", param: "sin" },
  PENDING: { label: "Pendiente de entregar", tone: "orange", param: "pendiente" },
  DELIVERED: { label: "Entregada", tone: "sky", param: "entregada" },
  ACTIVE: { label: "Ya ingresó", tone: "green", param: "ingreso" },
};

export function credentialStatusFromParam(param: string | undefined): CredentialStatus | undefined {
  return CREDENTIAL_STATUSES.find((s) => CREDENTIAL_STATUS_META[s].param === param);
}

export interface CredentialFacts {
  /** Hay fila en `user_credentials` sin `approved_at` (cuenta por aprobar). */
  awaitingApproval?: boolean;
  username: string | null;
  hasTemporaryPassword: boolean;
  issuedAt: Date | null;
  deliveredAt: Date | null;
  lastLoginAt: Date | null;
}

export function deriveCredentialStatus(facts: CredentialFacts): CredentialStatus {
  if (facts.awaitingApproval) return "AWAITING";
  const loggedInAfterIssue =
    facts.lastLoginAt !== null && (facts.issuedAt === null || facts.lastLoginAt >= facts.issuedAt);
  if (facts.hasTemporaryPassword) {
    if (loggedInAfterIssue) return "ACTIVE";
    return facts.deliveredAt ? "DELIVERED" : "PENDING";
  }
  if (facts.lastLoginAt) return "ACTIVE";
  return "NONE";
}

/**
 * Roles que aparecen en la pantalla de credenciales. Los acudientes NO tienen
 * cuenta propia: la familia entra con el usuario del estudiante y paga en el
 * portal público.
 */
export const CREDENTIAL_ROLES = ["STUDENT", "TEACHER"] as const;
export type CredentialRole = (typeof CREDENTIAL_ROLES)[number];

export const CREDENTIAL_ROLE_PARAMS: Record<CredentialRole, string> = {
  STUDENT: "estudiantes",
  TEACHER: "docentes",
};

export function credentialRoleFromParam(param: string | undefined): CredentialRole {
  return CREDENTIAL_ROLES.find((r) => CREDENTIAL_ROLE_PARAMS[r] === param) ?? "STUDENT";
}

import "server-only";
import { notFound, redirect } from "next/navigation";
import { can, type Permission } from "./permissions";
import type { Role } from "./roles";
import { getMfaState } from "./mfa";
import { mfaRequiredFor } from "./mfa-policy";
import { getSession, type SessionUser } from "./session";

/** Ruta donde el personal activa el autenticador obligatorio. */
export const MFA_SETUP_PATH = "/seguridad/autenticador";

/**
 * Exige sesión válida; si no hay, envía a `/login`.
 *
 * Si el rol exige autenticador (ADMIN, ver `mfa-policy.ts`) y aún no lo
 * activó, toda página y Server Action protegida lo envía a configurarlo:
 * nadie maneja cartera ni usuarios solo con contraseña. La página de
 * configuración pasa `{ allowPendingMfa: true }`.
 */
export async function requireSession(options: { allowPendingMfa?: boolean } = {}): Promise<SessionUser> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!options.allowPendingMfa && mfaRequiredFor(session.user.role)) {
    const mfa = await getMfaState(session.user.id);
    if (!mfa.enabled) redirect(MFA_SETUP_PATH);
  }
  return session.user;
}

/**
 * Exige uno de los roles indicados. Ante un rol no autorizado responde 404 para
 * no revelar la existencia del recurso (REGLAS.md §3.1).
 */
export async function requireRole<const R extends Role>(
  ...roles: R[]
): Promise<SessionUser & { role: R }> {
  const user = await requireSession();
  if (!(roles as Role[]).includes(user.role)) notFound();
  return user as SessionUser & { role: R };
}

/**
 * Exige un permiso de la matriz (`permissions.ts`). Úsese en páginas, Server
 * Actions y Route Handlers; el alcance sobre el recurso se valida aparte.
 */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireSession();
  if (!can(user.role, permission)) notFound();
  return user;
}

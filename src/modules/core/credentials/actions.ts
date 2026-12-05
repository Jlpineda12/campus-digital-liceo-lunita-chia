"use server";

import { and, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { academicYears, sessions, users } from "@/db/schema";
import { recordAudit } from "@/modules/core/audit/service";
import type { ResetCompleteState } from "@/modules/core/auth/actions";
import { requirePermission, requireSession } from "@/modules/core/auth/guards";
import { hashPassword } from "@/modules/core/auth/password";
import { validateNewPassword } from "@/modules/core/auth/password-policy";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta, getSession, revokeAllUserSessions } from "@/modules/core/auth/session";
import { parseCredentialParams } from "./filters";
import { getCredentialSubject, listSubjectsForBulk } from "./queries";
import {
  issueCredential,
  loadTakenUsernames,
  markCredentialsDelivered,
  prepareTemporaryPasswords,
  retireTemporaryCredential,
} from "./service";
import { CREDENTIAL_ROLE_PARAMS } from "./status";

export interface IssuedCredentialView {
  userId: string;
  fullName: string;
  username: string;
  temporaryPassword: string | null;
}

export interface CredentialActionState {
  status: "idle" | "success" | "error";
  message?: string;
  /** Se muestran UNA vez; luego quedan disponibles en fichas/exportación. */
  issued?: IssuedCredentialView[];
}

/** Máximo por clic: el hash scrypt cuesta ~50 ms por cuenta. */
const MAX_BULK_CREDENTIALS = 300;

/* ---------------------------------------------------------------------------
   Aprobar el acceso (cuenta creada al matricular) o restablecer la contraseña
   temporal de una persona. Ambas emiten una contraseña temporal nueva.
   --------------------------------------------------------------------------- */

export async function resetCredentialAction(
  _prev: CredentialActionState,
  formData: FormData,
): Promise<CredentialActionState> {
  const actor = await requirePermission("credentials.manage");
  const parsed = z.uuid().safeParse(formText(formData, "userId"));
  if (!parsed.success) return { status: "error", message: "Selecciona una cuenta válida." };

  const subject = await getCredentialSubject(parsed.data);
  if (!subject || !subject.isActive) {
    return { status: "error", message: "La cuenta no existe o está inactiva." };
  }

  const { ip } = await getRequestMeta();
  const issued = await db.transaction(async (tx) => {
    const result = await issueCredential(tx, subject, { actorUserId: actor.id, force: true });
    await revokeAllUserSessions(
      subject.id,
      { actorUserId: actor.id, reason: "Restablecimiento de credencial temporal", ipAddress: ip },
      tx,
    );
    await recordAudit(
      {
        actorUserId: actor.id,
        action: subject.awaitingApproval ? "CREDENTIALS_ISSUED" : "CREDENTIALS_RESET",
        entityType: "user",
        entityId: subject.id,
        after: { username: result.username, role: subject.role, approved: subject.awaitingApproval || undefined },
        ipAddress: ip,
      },
      tx,
    );
    return result;
  });

  refresh();
  return {
    status: "success",
    message: subject.awaitingApproval
      ? `Acceso aprobado para ${subject.firstName} ${subject.lastName}. Ya puedes imprimir su ficha.`
      : `Nueva contraseña temporal para ${subject.firstName} ${subject.lastName}. Las sesiones abiertas se cerraron.`,
    issued: [
      {
        userId: subject.id,
        fullName: `${subject.firstName} ${subject.lastName}`,
        username: issued.username,
        temporaryPassword: issued.temporaryPassword,
      },
    ],
  };
}

/* ---------------------------------------------------------------------------
   En lote, con los filtros de la pantalla:
   - modo «aprobar»: da acceso a las cuentas creadas al matricular;
   - modo «generar»: crea usuario/contraseña a quienes aún no tienen.
   --------------------------------------------------------------------------- */

export async function generateCredentialsAction(
  _prev: CredentialActionState,
  formData: FormData,
): Promise<CredentialActionState> {
  const actor = await requirePermission("credentials.manage");
  const view = parseCredentialParams((key) => formText(formData, key));

  const [year] = await db
    .select({ id: academicYears.id, year: academicYears.year })
    .from(academicYears)
    .where(view.year ? eq(academicYears.year, view.year) : eq(academicYears.isCurrent, true))
    .limit(1);
  if (!year) return { status: "error", message: "No encontramos el año lectivo seleccionado." };

  const mode = formText(formData, "modo") === "aprobar" ? "awaiting" : "missing";
  const subjects = await listSubjectsForBulk(
    {
      role: view.role,
      academicYearId: year.id,
      level: view.level,
      gradeId: view.gradeId,
      groupId: view.groupId,
      query: view.query,
    },
    mode,
    MAX_BULK_CREDENTIALS + 1,
  );
  if (subjects.length === 0) {
    return {
      status: "success",
      message:
        mode === "awaiting"
          ? "No hay cuentas por aprobar con este filtro."
          : "Todas las cuentas de este filtro ya tienen usuario.",
      issued: [],
    };
  }
  const batch = subjects.slice(0, MAX_BULK_CREDENTIALS);
  const remaining = subjects.length > MAX_BULK_CREDENTIALS;

  // Contraseñas solo para quien nunca ha ingresado (no se reemplaza la clave de quien ya usa el Campus).
  // Al aprobar, siempre: la cuenta aún no tiene una contraseña utilizable.
  const needsPassword = batch.filter((s) => mode === "awaiting" || s.lastLoginAt === null);
  const prepared = await prepareTemporaryPasswords(needsPassword);
  const preparedById = new Map(needsPassword.map((s, i) => [s.id, prepared[i]!]));

  const { ip } = await getRequestMeta();
  const issued = await db.transaction(async (tx) => {
    const taken = await loadTakenUsernames(tx);
    const results: IssuedCredentialView[] = [];
    for (const subject of batch) {
      const result = await issueCredential(tx, subject, {
        actorUserId: actor.id,
        force: mode === "awaiting",
        taken,
        prepared: preparedById.get(subject.id),
      });
      results.push({
        userId: subject.id,
        fullName: `${subject.firstName} ${subject.lastName}`,
        username: result.username,
        temporaryPassword: result.temporaryPassword,
      });
    }
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "CREDENTIALS_ISSUED",
        entityType: "credential_batch",
        entityId: `${CREDENTIAL_ROLE_PARAMS[view.role]}:${year.year}:${view.groupId ?? view.gradeId ?? view.level ?? "todos"}`,
        after: {
          mode: mode === "awaiting" ? "approve" : "generate",
          role: view.role,
          year: year.year,
          level: view.level ?? null,
          gradeId: view.gradeId ?? null,
          groupId: view.groupId ?? null,
          issued: results.filter((r) => r.temporaryPassword).length,
          usernameOnly: results.filter((r) => !r.temporaryPassword).length,
          userIds: results.map((r) => r.userId),
        },
        ipAddress: ip,
      },
      tx,
    );
    return results;
  });

  const withPassword = issued.filter((r) => r.temporaryPassword).length;
  const usernameOnly = issued.length - withPassword;
  refresh();
  return {
    status: "success",
    message: [
      mode === "awaiting"
        ? `Se aprobó el acceso de ${withPassword} cuentas. Ya puedes imprimir o exportar sus fichas.`
        : `Se generaron ${withPassword} credenciales nuevas.`,
      usernameOnly > 0 ? `${usernameOnly} cuentas que ya usan el Campus recibieron usuario y conservaron su contraseña.` : "",
      remaining ? "Quedan más cuentas en este filtro: vuelve a pulsar el botón para continuar." : "",
    ]
      .filter(Boolean)
      .join(" "),
    issued,
  };
}

/* ---------------------------------------------------------------------------
   Cambio obligatorio de la contraseña temporal (primer ingreso)
   --------------------------------------------------------------------------- */

const changeTemporarySchema = z
  .object({
    password: z.string({ error: "Escribe la nueva contraseña." }).min(1, "Escribe la nueva contraseña.").max(200),
    confirm: z.string({ error: "Confirma la nueva contraseña." }).min(1, "Confirma la nueva contraseña."),
  })
  .refine((data) => data.password === data.confirm, {
    message: "Las contraseñas no coinciden.",
    path: ["confirm"],
  });

export async function changeTemporaryPasswordAction(
  _prev: ResetCompleteState,
  formData: FormData,
): Promise<ResetCompleteState> {
  const actor = await requireSession();
  const session = await getSession();
  const parsed = changeTemporarySchema.safeParse({
    password: formData.get("password") ?? undefined,
    confirm: formData.get("confirm") ?? undefined,
  });
  if (!parsed.success) {
    const fieldErrors: ResetCompleteState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if ((field === "password" || field === "confirm") && !fieldErrors[field]) fieldErrors[field] = issue.message;
    }
    return { status: "error", fieldErrors };
  }

  const [account] = await db
    .select({
      documentNumber: users.documentNumber,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(users)
    .where(eq(users.id, actor.id))
    .limit(1);
  if (!account) redirect("/login");

  const problems = validateNewPassword(parsed.data.password, account);
  if (account.username && parsed.data.password.toLowerCase().includes(account.username)) {
    problems.push("No uses tu usuario dentro de la contraseña.");
  }
  if (problems.length > 0) return { status: "error", problems };

  const passwordHash = await hashPassword(parsed.data.password);
  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, actor.id));
    await retireTemporaryCredential(tx, actor.id);
    // Se conserva la sesión actual; se cierran las demás (otros dispositivos).
    await tx
      .delete(sessions)
      .where(session ? and(eq(sessions.userId, actor.id), ne(sessions.id, session.id)) : eq(sessions.userId, actor.id));
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "PASSWORD_CHANGED_FIRST_LOGIN",
        entityType: "user",
        entityId: actor.id,
        ipAddress: ip,
      },
      tx,
    );
  });
  redirect("/dashboard");
}

/* ---------------------------------------------------------------------------
   Fichas impresas: pasan de «Pendiente de entregar» a «Entregada»
   --------------------------------------------------------------------------- */

const deliveredSchema = z.array(z.uuid()).min(1).max(2000);

export async function markCredentialsDeliveredAction(userIds: string[]): Promise<{ marked: number }> {
  const actor = await requirePermission("credentials.manage");
  const parsed = deliveredSchema.safeParse(userIds);
  if (!parsed.success) return { marked: 0 };
  // Sin refresh(): volver a pintar las fichas registraría otra exportación en la auditoría.
  const marked = await markCredentialsDelivered(db, parsed.data, actor.id);
  return { marked };
}

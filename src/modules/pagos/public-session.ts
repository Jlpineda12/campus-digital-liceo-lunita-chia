import "server-only";
import { randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { guardianLinks, publicPayChallenges, publicPaySessions, users } from "@/db/schema";
import { generateToken, hashToken, isWellFormedToken } from "@/modules/core/auth/tokens";
import { keyedHash } from "@/modules/core/security/server-keys";
import type { PublicFamilyKey } from "./public-account";

/**
 * Segundo factor del portal público de pagos (posesión del correo):
 *
 * 1. Documento del estudiante + documento del acudiente → se envía un código de
 *    6 dígitos al correo registrado del acudiente responsable financiero.
 * 2. Código correcto → sesión corta (20 min) en cookie httpOnly, SameSite=Strict,
 *    limitada a ese estudiante. Los documentos ya no viajan en cada acción.
 *
 * Guardado mínimo (Ley 1581): solo el HMAC del código y el SHA-256 del token.
 */
export const PUBLIC_PAY_COOKIE = "lunita_pago";
export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
export const PORTAL_SESSION_TTL_MS = 20 * 60 * 1000;
const CODE_PURPOSE = "public-pay-otp-v1";

function codeHash(challengeId: string, code: string): string {
  return keyedHash(CODE_PURPOSE, `${challengeId}:${code}`);
}

export function generateSixDigitCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Crea el reto e invalida los anteriores del mismo estudiante (solo vale el último código). */
export async function createPayChallenge(
  family: PublicFamilyKey,
  ip: string | null,
): Promise<{ challengeId: string; code: string }> {
  const code = generateSixDigitCode();
  const challengeId = await db.transaction(async (tx) => {
    await tx
      .update(publicPayChallenges)
      .set({ consumedAt: new Date() })
      .where(and(eq(publicPayChallenges.studentId, family.studentId), isNull(publicPayChallenges.consumedAt)));
    const [row] = await tx
      .insert(publicPayChallenges)
      .values({
        studentId: family.studentId,
        guardianId: family.guardianId,
        codeHash: "pendiente",
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
        ipAddress: ip,
      })
      .returning({ id: publicPayChallenges.id });
    await tx
      .update(publicPayChallenges)
      .set({ codeHash: codeHash(row!.id, code) })
      .where(eq(publicPayChallenges.id, row!.id));
    return row!.id;
  });
  return { challengeId, code };
}

export type ChallengeResult =
  | { ok: true; studentId: string; guardianId: string }
  | { ok: false; reason: "invalid" | "expired" | "exhausted"; studentId?: string };

/**
 * Verifica el código con bloqueo de fila: dos envíos simultáneos no pueden
 * gastar el mismo intento ni consumir el reto dos veces.
 */
export async function verifyPayChallenge(challengeId: string, code: string): Promise<ChallengeResult> {
  const normalized = code.replace(/\D/g, "");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(publicPayChallenges)
      .where(eq(publicPayChallenges.id, challengeId))
      .for("update")
      .limit(1);
    if (!row || row.consumedAt) return { ok: false, reason: "expired" } as const;
    if (row.expiresAt.getTime() <= Date.now()) return { ok: false, reason: "expired", studentId: row.studentId } as const;
    if (row.attempts >= CODE_MAX_ATTEMPTS) {
      return { ok: false, reason: "exhausted", studentId: row.studentId } as const;
    }
    const expected = Buffer.from(row.codeHash);
    const given = Buffer.from(normalized.length === 6 ? codeHash(row.id, normalized) : "x".repeat(row.codeHash.length));
    const match = expected.length === given.length && timingSafeEqual(expected, given);
    if (!match) {
      const attempts = row.attempts + 1;
      await tx
        .update(publicPayChallenges)
        .set({ attempts, ...(attempts >= CODE_MAX_ATTEMPTS ? { consumedAt: new Date() } : {}) })
        .where(eq(publicPayChallenges.id, row.id));
      return {
        ok: false,
        reason: attempts >= CODE_MAX_ATTEMPTS ? "exhausted" : "invalid",
        studentId: row.studentId,
      } as const;
    }
    await tx.update(publicPayChallenges).set({ consumedAt: new Date() }).where(eq(publicPayChallenges.id, row.id));
    return { ok: true, studentId: row.studentId, guardianId: row.guardianId } as const;
  });
}

const cookieOptions = (maxAgeS: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
  maxAge: maxAgeS,
});

export async function startPortalSession(studentId: string, guardianId: string, ip: string | null): Promise<Date> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + PORTAL_SESSION_TTL_MS);
  // Limpieza perezosa de sesiones vencidas (tabla pequeña).
  await db.delete(publicPaySessions).where(lt(publicPaySessions.expiresAt, new Date()));
  await db.insert(publicPaySessions).values({ id: hashToken(token), studentId, guardianId, expiresAt, ipAddress: ip });
  (await cookies()).set(PUBLIC_PAY_COOKIE, token, cookieOptions(PORTAL_SESSION_TTL_MS / 1000));
  return expiresAt;
}

/**
 * Familia de la sesión del portal, revalidada en cada acción: la sesión no ha
 * vencido, el estudiante sigue activo y el acudiente sigue siendo responsable
 * financiero (si Secretaría cambia el vínculo, el acceso cae de inmediato).
 */
export async function getPortalFamily(): Promise<(PublicFamilyKey & { expiresAt: Date }) | null> {
  const token = (await cookies()).get(PUBLIC_PAY_COOKIE)?.value;
  if (!token || !isWellFormedToken(token)) return null;
  const guardian = db
    .select({ id: users.id, email: users.email, firstName: users.firstName, lastName: users.lastName })
    .from(users)
    .as("guardian");
  const [row] = await db
    .select({
      expiresAt: publicPaySessions.expiresAt,
      studentId: users.id,
      studentFirstName: users.firstName,
      studentLastName: users.lastName,
      guardianId: guardian.id,
      guardianEmail: guardian.email,
      guardianFirstName: guardian.firstName,
      guardianLastName: guardian.lastName,
    })
    .from(publicPaySessions)
    .innerJoin(users, and(eq(users.id, publicPaySessions.studentId), eq(users.isActive, true)))
    .innerJoin(
      guardianLinks,
      and(
        eq(guardianLinks.studentId, publicPaySessions.studentId),
        eq(guardianLinks.guardianId, publicPaySessions.guardianId),
        eq(guardianLinks.isFinancialResponsible, true),
      ),
    )
    .innerJoin(guardian, eq(guardian.id, publicPaySessions.guardianId))
    .where(and(eq(publicPaySessions.id, hashToken(token)), gt(publicPaySessions.expiresAt, new Date())))
    .limit(1);
  if (!row) return null;
  return {
    studentId: row.studentId,
    guardianId: row.guardianId,
    guardianEmail: row.guardianEmail,
    guardianName: `${row.guardianFirstName} ${row.guardianLastName}`.trim(),
    studentFirstName: row.studentFirstName,
    studentLastName: row.studentLastName,
    expiresAt: row.expiresAt,
  };
}

export async function endPortalSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(PUBLIC_PAY_COOKIE)?.value;
  if (token && isWellFormedToken(token)) {
    await db.delete(publicPaySessions).where(eq(publicPaySessions.id, hashToken(token)));
  }
  store.delete(PUBLIC_PAY_COOKIE);
}

/** Familia por ids (justo después de verificar el código; la cookie aún no viaja). */
export async function getPortalFamilyFor(studentId: string, guardianId: string): Promise<PublicFamilyKey | null> {
  const guardian = db
    .select({ id: users.id, email: users.email, firstName: users.firstName, lastName: users.lastName })
    .from(users)
    .as("guardian");
  const [row] = await db
    .select({
      studentFirstName: users.firstName,
      studentLastName: users.lastName,
      guardianEmail: guardian.email,
      guardianFirstName: guardian.firstName,
      guardianLastName: guardian.lastName,
    })
    .from(users)
    .innerJoin(
      guardianLinks,
      and(
        eq(guardianLinks.studentId, users.id),
        eq(guardianLinks.guardianId, guardianId),
        eq(guardianLinks.isFinancialResponsible, true),
      ),
    )
    .innerJoin(guardian, eq(guardian.id, guardianLinks.guardianId))
    .where(and(eq(users.id, studentId), eq(users.isActive, true)))
    .limit(1);
  if (!row) return null;
  return {
    studentId,
    guardianId,
    guardianEmail: row.guardianEmail,
    guardianName: `${row.guardianFirstName} ${row.guardianLastName}`.trim(),
    studentFirstName: row.studentFirstName,
    studentLastName: row.studentLastName,
  };
}

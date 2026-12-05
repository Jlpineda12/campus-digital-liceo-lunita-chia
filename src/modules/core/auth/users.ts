import "server-only";
import { eq } from "drizzle-orm";
import { looksLikeUsername } from "@/modules/core/credentials/username";
import { db } from "@/db";
import { users } from "@/db/schema";

/**
 * Busca la cuenta por correo (si contiene "@"), por usuario (`nombre.apellido`)
 * o por número de documento. Recibe la llave de `loginKey()`.
 */
export async function findUserForLogin(normalizedIdentifier: string) {
  const column = normalizedIdentifier.includes("@")
    ? users.email
    : looksLikeUsername(normalizedIdentifier)
      ? users.username
      : users.documentNumber;
  const [user] = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      isActive: users.isActive,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
    })
    .from(users)
    .where(eq(column, normalizedIdentifier))
    .limit(1);
  return user ?? null;
}

export async function findUserIdByDocument(documentNumber: string): Promise<string | null> {
  const [user] = await db
    .select({ id: users.id, isActive: users.isActive })
    .from(users)
    .where(eq(users.documentNumber, documentNumber))
    .limit(1);
  return user?.isActive ? user.id : null;
}

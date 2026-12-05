/**
 * Usuarios de acceso legibles para el Campus (`nombre.apellido`).
 * Archivo puro: lo usan el servidor (al emitir credenciales), el inicio de sesión
 * y las pruebas.
 *
 * Reglas:
 * - minúsculas, sin tildes ni diéresis; la «ñ» pasa a «n»;
 * - primer nombre + primer apellido (las partículas «de», «del», «la»… se unen
 *   al apellido: «De la Torre» → «delatorre»);
 * - si el usuario ya existe se agrega un número: `maria.gomez`, `maria.gomez2`…
 */

export const USERNAME_MAX_LENGTH = 30;

/** Usuario válido: dos o más partes alfanuméricas separadas por punto, empieza por letra. */
export const USERNAME_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z0-9]+)+$/;

const SURNAME_PARTICLES = new Set(["de", "del", "la", "las", "los", "y", "da", "dos", "van", "von"]);

function asciiWords(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
}

/** Primer apellido, uniendo las partículas que lo anteceden («de la torre» → «delatorre»). */
function firstSurname(words: string[]): string {
  let result = "";
  for (const word of words) {
    result += word;
    if (!SURNAME_PARTICLES.has(word)) break;
  }
  return result;
}

/** Base del usuario a partir de nombres y apellidos (sin sufijo numérico). */
export function buildUsernameBase(firstName: string, lastName: string): string {
  const first = (asciiWords(firstName)[0] ?? "").replace(/[^a-z0-9]/g, "");
  const last = firstSurname(asciiWords(lastName)).replace(/[^a-z0-9]/g, "");

  const parts = [first || "estudiante", last || "lunita"].map((p) => p.slice(0, 14));
  // Debe empezar por letra (USERNAME_PATTERN).
  if (!/^[a-z]/.test(parts[0]!)) parts[0] = `u${parts[0]}`;
  return parts.join(".").slice(0, USERNAME_MAX_LENGTH - 3);
}

/** Primer usuario libre: la base o la base con sufijo 2, 3, 4… */
export function pickAvailableUsername(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** ¿El texto escrito en /login parece un usuario (y no un documento o correo)? */
export function looksLikeUsername(value: string): boolean {
  const v = value.trim().toLowerCase();
  return v.length <= USERNAME_MAX_LENGTH + 5 && !v.includes("@") && USERNAME_PATTERN.test(v);
}

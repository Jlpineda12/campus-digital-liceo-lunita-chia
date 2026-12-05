import { randomInt } from "node:crypto";
import { validateNewPassword, type PasswordContext } from "@/modules/core/auth/password-policy";

/**
 * Contraseñas temporales legibles para niños y familias: dos palabras sencillas
 * en español y cuatro dígitos, p. ej. `Tigre-Mango-4827`.
 *
 * Con 200 palabras: 200² × 10⁴ ≈ 4×10⁸ combinaciones (~28,6 bits) elegidas con
 * `crypto.randomInt`. Suficiente para un secreto de un solo uso protegido por el
 * límite de intentos de /login (IP + cuenta) y que se cambia al primer ingreso.
 * Sin tildes, sin «ñ» y sin letras ambiguas para dictarla o copiarla sin errores.
 */
export const TEMP_PASSWORD_WORDS = [
  "Abeja", "Agua", "Aguila", "Ala", "Alce", "Arbol", "Arco", "Arena", "Arroz", "Ave",
  "Balon", "Banco", "Barco", "Bosque", "Brisa", "Buho", "Burbuja", "Cabra", "Cacao", "Cafe",
  "Calma", "Camino", "Campo", "Canoa", "Caracol", "Carro", "Casa", "Castor", "Cebra", "Cerro",
  "Cielo", "Cisne", "Cocina", "Coco", "Cohete", "Color", "Cometa", "Conejo", "Coral", "Corona",
  "Cuento", "Cueva", "Delfin", "Disco", "Dragon", "Ducha", "Duna", "Eco", "Elefante", "Escoba",
  "Estrella", "Faro", "Fiesta", "Flauta", "Flor", "Foca", "Fresa", "Fruta", "Fuego", "Gato",
  "Globo", "Gorila", "Gota", "Grillo", "Guitarra", "Hada", "Helado", "Hielo", "Hoja", "Hormiga",
  "Huerto", "Iglu", "Isla", "Jaguar", "Jardin", "Jirafa", "Juego", "Kiwi", "Koala", "Lago",
  "Lapiz", "Leon", "Libro", "Lima", "Limon", "Lince", "Llama", "Lluvia", "Lobo", "Loro",
  "Maiz", "Mango", "Mapa", "Mar", "Marea", "Mesa", "Miel", "Mono", "Montana", "Mora",
  "Nave", "Nido", "Nieve", "Nube", "Nuez", "Oasis", "Ola", "Olivo", "Orca", "Oro",
  "Oso", "Oveja", "Palma", "Paloma", "Pan", "Panda", "Papaya", "Parque", "Pato", "Pera",
  "Perro", "Pez", "Piano", "Pina", "Pino", "Pinta", "Planeta", "Playa", "Pluma", "Pollito",
  "Puente", "Pulpo", "Puma", "Queso", "Radio", "Rana", "Rayo", "Reloj", "Rio", "Roble",
  "Roca", "Rueda", "Sabana", "Sal", "Salto", "Sandia", "Sapo", "Selva", "Semilla", "Silla",
  "Sol", "Sombra", "Sonrisa", "Taza", "Tambor", "Tigre", "Tierra", "Tomate", "Toro", "Tortuga",
  "Trebol", "Tren", "Trigo", "Trompo", "Tucan", "Tulipan", "Uva", "Vaca", "Valle", "Vela",
  "Velero", "Venado", "Verano", "Viento", "Violin", "Volcan", "Yate", "Yoyo", "Zanahoria", "Zorro",
  "Abrazo", "Acuarela", "Ancla", "Antena", "Avena", "Bambu", "Baul", "Bigote", "Brujula", "Cactus",
  "Canela", "Cascada", "Cereza", "Chispa", "Ciruela", "Colibri", "Cristal", "Durazno", "Espiga", "Girasol",
] as const;

function pick<T>(items: readonly T[]): T {
  return items[randomInt(items.length)]!;
}

/**
 * Genera una contraseña temporal que además cumple la política de contraseñas
 * nuevas (longitud, letras + números, sin el nombre o documento de la persona).
 */
export function generateTemporaryPassword(context: PasswordContext = {}): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const first = pick(TEMP_PASSWORD_WORDS);
    let second = pick(TEMP_PASSWORD_WORDS);
    while (second === first) second = pick(TEMP_PASSWORD_WORDS);
    const digits = String(randomInt(10_000)).padStart(4, "0");
    const candidate = `${first}-${second}-${digits}`;
    if (validateNewPassword(candidate, context).length === 0) return candidate;
  }
  // Prácticamente inalcanzable: tres palabras siempre superan la política.
  return `${pick(TEMP_PASSWORD_WORDS)}-${pick(TEMP_PASSWORD_WORDS)}-${pick(TEMP_PASSWORD_WORDS)}-${randomInt(10, 100)}`;
}

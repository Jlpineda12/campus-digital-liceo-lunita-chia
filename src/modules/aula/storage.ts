import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describeAllowedMimes, detectAllowedMagicBytes, type AllowedMime } from "./magic-bytes";

export { detectAllowedMagicBytes, type AllowedMime };
export { AUDIO_MIMES, IMAGE_MIMES, OFFICE_MIMES } from "./magic-bytes";

/**
 * Almacenamiento privado en disco (fuera de `public/`) con validación estricta
 * de magic bytes. Nunca sirve archivos directamente sin verificación RBAC.
 */

export const MAX_RESOURCE_PDF_BYTES = 10 * 1024 * 1024; // 10 MB para guías docentes
export const MAX_SUBMISSION_FILE_BYTES = 5 * 1024 * 1024; // 5 MB para entregas de estudiantes
export const MAX_IMAGE_FILE_BYTES = 4 * 1024 * 1024; // 4 MB para banners de cursos e imágenes de quices
export const MAX_RESOURCE_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB por foto del material (celulares)
export const MAX_OFFICE_FILE_BYTES = 15 * 1024 * 1024; // 15 MB para Word, Excel y PowerPoint
export const MAX_AUDIO_FILE_BYTES = 8 * 1024 * 1024; // 8 MB (≈ 8 min en MP3 de 128 kbps)
export const MAX_RESOURCE_IMAGES_PER_UPLOAD = 12;

export type AulaStorageFolder = "resources" | "submissions" | "banners" | "quiz-images" | "quiz-audio";

const EXT_BY_MIME: Record<AllowedMime, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/webm": "webm",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

const MIME_BY_EXT: Record<string, AllowedMime> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  webm: "audio/webm",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

function getStorageRoot(): string {
  const configured = process.env.PRIVATE_STORAGE_DIR?.trim();
  if (configured) return path.resolve(configured);
  if (process.env.VERCEL) return path.resolve("/tmp", "campus-storage");
  return path.resolve(process.cwd(), ".storage", "campus");
}

function resolveSafeKeyPath(storageKey: string): string {
  // Solo permite llaves seguras dentro de `aula/<folder>/<uuid>.<ext>`.
  if (!/^aula\/(resources|submissions|banners|quiz-images|quiz-audio)\/[0-9a-f-]{36}\.(pdf|png|jpg|webp|mp3|m4a|ogg|wav|webm|docx|xlsx|pptx)$/i.test(storageKey)) {
    throw new Error("Llave de almacenamiento inválida.");
  }
  const root = getStorageRoot();
  const full = path.resolve(root, storageKey);
  if (!full.startsWith(`${root}${path.sep}`)) {
    throw new Error("Ruta de almacenamiento fuera de la raíz permitida.");
  }
  return full;
}

export async function savePrivateAulaFile(options: {
  folder: AulaStorageFolder;
  file: File;
  allowedMimes: readonly AllowedMime[];
  maxBytes: number;
}): Promise<{ ok: true; storageKey: string; sizeBytes: number; mime: AllowedMime } | { ok: false; message: string }> {
  const { folder, file, allowedMimes, maxBytes } = options;
  if (file.size <= 0) return { ok: false, message: "El archivo está vacío." };
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, message: `El archivo supera el límite máximo de ${mb} MB.` };
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = detectAllowedMagicBytes(buffer);
  if (!detected || !allowedMimes.includes(detected)) {
    return { ok: false, message: describeAllowedMimes(allowedMimes) };
  }

  const ext = EXT_BY_MIME[detected];
  const storageKey = `aula/${folder}/${randomUUID()}.${ext}`;
  const targetPath = resolveSafeKeyPath(storageKey);

  await mkdir(/* turbopackIgnore: true */ path.dirname(targetPath), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ targetPath, buffer, { mode: 0o600 });

  return { ok: true, storageKey, sizeBytes: buffer.length, mime: detected };
}

export async function readPrivateAulaFile(storageKey: string): Promise<{
  buffer: Buffer;
  mime: AllowedMime;
  ext: string;
} | null> {
  try {
    const fullPath = resolveSafeKeyPath(storageKey);
    const buffer = await readFile(/* turbopackIgnore: true */ fullPath);
    const ext = path.extname(storageKey).slice(1).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) return null;
    return { buffer, mime, ext };
  } catch {
    return null;
  }
}

export async function deletePrivateAulaFile(storageKey: string | null | undefined): Promise<void> {
  if (!storageKey) return;
  try {
    const fullPath = resolveSafeKeyPath(storageKey);
    await unlink(/* turbopackIgnore: true */ fullPath);
  } catch {
    // Si el archivo ya no existe en disco, ignorar silenciosamente.
  }
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

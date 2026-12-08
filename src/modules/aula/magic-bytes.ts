/**
 * Validación pura de magic bytes para archivos de Órbita Virtual.
 * Ignora extensiones o encabezados Content-Type falsificados: el tipo real
 * se deduce del contenido. Los documentos de Office (ZIP) se abren y se revisa
 * su directorio central; los que traen macros (vbaProject.bin) se rechazan.
 */

export type ImageMime = "image/png" | "image/jpeg" | "image/webp";
export type AudioMime = "audio/mpeg" | "audio/mp4" | "audio/ogg" | "audio/wav" | "audio/webm";
export type OfficeMime =
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export type AllowedMime = "application/pdf" | ImageMime | AudioMime | OfficeMime;

export const IMAGE_MIMES: readonly ImageMime[] = ["image/png", "image/jpeg", "image/webp"];
export const AUDIO_MIMES: readonly AudioMime[] = ["audio/mpeg", "audio/mp4", "audio/ogg", "audio/wav", "audio/webm"];
export const OFFICE_MIMES: readonly OfficeMime[] = [
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];

function startsWith(buffer: Buffer, bytes: readonly number[], offset = 0): boolean {
  if (buffer.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buffer[offset + i] === b);
}

function ascii(buffer: Buffer, offset: number, length: number): string {
  if (buffer.length < offset + length) return "";
  return buffer.toString("latin1", offset, offset + length);
}

/** Nombres de las entradas de un ZIP leyendo su directorio central (sin descomprimir). */
export function listZipEntries(buffer: Buffer, maxEntries = 4000): string[] | null {
  if (buffer.length < 22) return null;
  // Fin del directorio central: firma 0x06054b50 en los últimos 64 KB + 22 bytes.
  const min = Math.max(0, buffer.length - 65_557);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const total = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  if (total > maxEntries || offset >= buffer.length) return null;
  const names: string[] = [];
  for (let n = 0; n < total; n++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) return null;
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    if (offset + 46 + nameLen > buffer.length) return null;
    names.push(buffer.toString("utf8", offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

// Rutas absolutas o con «..», macros VBA y ejecutables embebidos. (Los .bin de impresora
// de Excel son normales; solo se rechaza vbaProject.bin.)
const DANGEROUS_ENTRY = /(^\/|\.\.|vbaProject\.bin$|\.(exe|dll|js|vbs|bat|cmd|ps1|sh|msi|scr)$)/i;

/** DOCX / XLSX / PPTX sin macros ni ejecutables, con estructura OOXML válida. */
function detectOffice(buffer: Buffer): OfficeMime | null {
  const names = listZipEntries(buffer);
  if (!names || !names.includes("[Content_Types].xml")) return null;
  if (names.some((n) => DANGEROUS_ENTRY.test(n) && !/^(word|xl|ppt)\/media\//.test(n))) return null;
  if (names.includes("word/document.xml")) return OFFICE_MIMES[0]!;
  if (names.includes("xl/workbook.xml")) return OFFICE_MIMES[1]!;
  if (names.includes("ppt/presentation.xml")) return OFFICE_MIMES[2]!;
  return null;
}

function detectAudio(buffer: Buffer): AudioMime | null {
  // MP3 con etiqueta ID3 o trama MPEG-1/2 capa III (sincronía de 11 bits).
  if (ascii(buffer, 0, 3) === "ID3") return "audio/mpeg";
  if (buffer[0] === 0xff && (buffer[1]! & 0xe0) === 0xe0 && (buffer[1]! & 0x06) === 0x02) return "audio/mpeg";
  if (ascii(buffer, 0, 4) === "OggS") return "audio/ogg";
  if (ascii(buffer, 0, 4) === "RIFF" && ascii(buffer, 8, 4) === "WAVE") return "audio/wav";
  // WebM / Matroska (grabaciones hechas desde el navegador)
  if (startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3])) return "audio/webm";
  // M4A / MP4 de audio: ....ftyp<marca>
  if (ascii(buffer, 4, 4) === "ftyp" && /^(M4A |M4B |mp42|mp41|isom|iso2|dash)$/.test(ascii(buffer, 8, 4))) {
    return "audio/mp4";
  }
  return null;
}

/** Detecta el tipo real del archivo por sus magic bytes. */
export function detectAllowedMagicBytes(buffer: Buffer): AllowedMime | null {
  if (buffer.length < 12) return null;
  if (ascii(buffer, 0, 5) === "%PDF-") return "application/pdf";
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (ascii(buffer, 0, 4) === "RIFF" && ascii(buffer, 8, 4) === "WEBP") return "image/webp";
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04])) return detectOffice(buffer);
  return detectAudio(buffer);
}

/** Texto amable para el mensaje de error según los tipos aceptados. */
export function describeAllowedMimes(allowed: readonly AllowedMime[]): string {
  const parts: string[] = [];
  if (allowed.includes("application/pdf")) parts.push("PDF");
  if (allowed.some((m) => (IMAGE_MIMES as readonly string[]).includes(m))) parts.push("imágenes PNG, JPG o WebP");
  if (allowed.some((m) => (AUDIO_MIMES as readonly string[]).includes(m))) parts.push("audios MP3, M4A, OGG, WAV o WebM");
  if (allowed.some((m) => (OFFICE_MIMES as readonly string[]).includes(m))) {
    parts.push("documentos Word, Excel o PowerPoint sin macros");
  }
  if (parts.length === 0) return "Tipo de archivo no permitido.";
  const last = parts.pop()!;
  return `Solo se permiten ${parts.length ? `${parts.join(", ")} o ${last}` : last} (archivos válidos).`;
}

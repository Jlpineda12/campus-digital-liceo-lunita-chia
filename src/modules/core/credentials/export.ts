import type { CredentialStatus } from "./status";

/**
 * Formato de exportación de credenciales (CSV para Excel en español y fichas).
 * Archivo puro.
 */

export interface CredentialExportRow {
  userId: string;
  role: "STUDENT" | "TEACHER";
  firstName: string;
  lastName: string;
  documentNumber: string;
  username: string | null;
  /** Contraseña temporal descifrada; `null` si la persona ya definió la suya. */
  temporaryPassword: string | null;
  groupName: string | null;
  gradeName: string | null;
  gradeOrder: number | null;
  levelName: string | null;
  status: CredentialStatus;
  statusLabel: string;
}

export const CREDENTIALS_CSV_HEADERS = [
  "Grupo",
  "Grado",
  "Nivel",
  "Apellidos",
  "Nombres",
  "Documento",
  "Usuario",
  "Contraseña temporal",
  "Estado",
  "Ingreso",
] as const;

/** Evita fórmulas al abrir en Excel (inyección CSV) y quita saltos de línea. */
export function sanitizeCsvCell(raw: string): string {
  const clean = raw.replace(/[\r\n]+/g, " ").trim();
  return /^[=+\-@\t]/.test(clean) ? `'${clean}` : clean;
}

function csvCell(value: string): string {
  const safe = sanitizeCsvCell(value);
  return /[;"\n,]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const NO_TEMP_PASSWORD_TEXT = "Ya definió su contraseña";

export function credentialCsvRow(row: CredentialExportRow, loginUrl: string): string[] {
  return [
    row.groupName ?? (row.role === "TEACHER" ? "Docentes" : "Sin grupo"),
    row.gradeName ?? "",
    row.levelName ?? "",
    row.lastName,
    row.firstName,
    row.documentNumber,
    row.username ?? "",
    row.temporaryPassword ?? NO_TEMP_PASSWORD_TEXT,
    row.statusLabel,
    loginUrl,
  ];
}

/** CSV separado por `;` con BOM UTF-8 (Excel en español lo abre con tildes correctas). */
export function buildCredentialsCsv(rows: readonly CredentialExportRow[], loginUrl: string): string {
  const lines = [
    CREDENTIALS_CSV_HEADERS.join(";"),
    ...rows.map((r) => credentialCsvRow(r, loginUrl).map(csvCell).join(";")),
  ];
  return `﻿${lines.join("\r\n")}`;
}

/** Orden de impresión: por grado, grupo y apellido (los docentes al final). */
export function sortForExport<T extends Pick<CredentialExportRow, "gradeOrder" | "groupName" | "lastName" | "firstName">>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      (a.gradeOrder ?? 999) - (b.gradeOrder ?? 999) ||
      (a.groupName ?? "").localeCompare(b.groupName ?? "", "es") ||
      a.lastName.localeCompare(b.lastName, "es") ||
      a.firstName.localeCompare(b.firstName, "es"),
  );
}

/** Agrupa filas por grupo para las fichas imprimibles. */
export function groupRowsForPrint<T extends Pick<CredentialExportRow, "groupName" | "role">>(
  rows: readonly T[],
): Array<{ key: string; label: string; rows: T[] }> {
  const map = new Map<string, { key: string; label: string; rows: T[] }>();
  for (const row of rows) {
    const label =
      row.groupName ?? (row.role === "TEACHER" ? "Docentes" : "Sin grupo");
    const bucket = map.get(label) ?? { key: label, label, rows: [] };
    bucket.rows.push(row);
    map.set(label, bucket);
  }
  return [...map.values()];
}

/** Nombre de archivo seguro: `credenciales_2027_7a.csv`. */
export function exportFileName(parts: ReadonlyArray<string | number | null | undefined>, ext: "csv" | "xlsx"): string {
  const slug = parts
    .filter((p) => p !== null && p !== undefined && String(p).length > 0)
    .map((p) =>
      String(p)
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
    )
    .join("_");
  return `${slug || "credenciales"}.${ext}`;
}

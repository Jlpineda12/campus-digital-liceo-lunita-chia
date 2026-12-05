import "server-only";
import ExcelJS from "exceljs";
import {
  CREDENTIALS_CSV_HEADERS,
  credentialCsvRow,
  groupRowsForPrint,
  sanitizeCsvCell,
  type CredentialExportRow,
} from "./export";

/** Libro de Excel con una hoja por grupo (o una sola de docentes). */
export async function buildCredentialsXlsx(rows: readonly CredentialExportRow[], loginUrl: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Campus Digital · Liceo Lunita de Chía";
  workbook.created = new Date();

  const used = new Set<string>();
  const buckets = groupRowsForPrint(rows);
  for (const bucket of buckets.length > 0 ? buckets : [{ key: "vacio", label: "Credenciales", rows: [] }]) {
    // Nombres de hoja: máx. 31 caracteres, sin \ / ? * [ ] : y únicos.
    let name = bucket.label.replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || "Hoja";
    for (let n = 2; used.has(name); n += 1) name = `${name.slice(0, 26)} ${n}`;
    used.add(name);

    const sheet = workbook.addWorksheet(name);
    sheet.columns = CREDENTIALS_CSV_HEADERS.map((header) => ({
      header,
      width: header === "Ingreso" ? 34 : header === "Contraseña temporal" ? 24 : header === "Usuario" ? 22 : 16,
    }));
    const head = sheet.getRow(1);
    head.font = { bold: true, color: { argb: "FFFFFFFF" } };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F1747" } };
    head.height = 22;
    for (const row of bucket.rows) sheet.addRow(credentialCsvRow(row, loginUrl).map(sanitizeCsvCell));
    sheet.views = [{ state: "frozen", ySplit: 1 }];
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

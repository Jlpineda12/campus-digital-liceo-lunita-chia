import ExcelJS from "exceljs";
import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/modules/core/audit/service";
import { can } from "@/modules/core/auth/permissions";
import { getRequestMeta, getSession } from "@/modules/core/auth/session";
import { createZip } from "@/modules/core/files/zip";
import { ANEXO_5A_COLUMNS, anexo5ACsv, anexo5AFileName, encodeLatin1 } from "@/modules/matriculas/simat-anexo5a";
import { simatInstitution } from "@/modules/matriculas/simat-config";
import { getSimatBoard, isSimatReady } from "@/modules/matriculas/simat-queries";
import { sanitizeExcelCell } from "@/modules/siga/cartera/calculator";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

/**
 * Archivo para el cargue masivo del SIMAT (Anexo 5A de colegios privados).
 *
 * - `formato=zip` (por defecto): CSV oficial sin encabezado, `;`, Windows-1252,
 *   dentro de un .zip. Solo incluye matrículas formalizadas, pendientes en el
 *   SIMAT y SIN errores de validación: lo que tiene errores no viaja al SIMAT.
 * - `formato=xlsx`: revisión para Secretaría con encabezados, errores y
 *   advertencias por estudiante (todas las matrículas formalizadas).
 *
 * Datos sensibles de menores: solo Secretaría (`simat.export`), sin caché y
 * con registro inmutable de quién descargó qué.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return new NextResponse("No autenticado.", { status: 401 });
  if (!can(session.user.role, "simat.export")) return new NextResponse("No autorizado.", { status: 403 });

  const year = Number(req.nextUrl.searchParams.get("anio") ?? "2027");
  if (!Number.isInteger(year) || year < 2025 || year > 2035) return new NextResponse("Año inválido.", { status: 400 });
  const format = req.nextUrl.searchParams.get("formato") === "xlsx" ? "xlsx" : "zip";

  const board = await getSimatBoard(year);
  const institution = simatInstitution();
  const baseName = anexo5AFileName(institution.daneCode, year);
  const { ip } = await getRequestMeta();

  if (format === "zip") {
    const rows = board.filter(isSimatReady);
    if (rows.length === 0) {
      return new NextResponse("No hay matrículas listas para el SIMAT (formalizadas, pendientes y sin errores).", {
        status: 409,
        headers: NO_STORE,
      });
    }
    await recordAudit({
      actorUserId: session.user.id,
      action: "SIMAT_EXPORTED",
      entityType: "admission_year",
      entityId: String(year),
      after: { year, rows: rows.length, format: "anexo5a-zip", ids: rows.map((r) => r.id) },
      ipAddress: ip,
    });
    const csv = encodeLatin1(anexo5ACsv(rows.map((r) => r.anexo5a)));
    const zip = createZip([{ name: `${baseName}.csv`, data: csv }]);
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${baseName}.zip"`,
      },
    });
  }

  const enrolled = board.filter((r) => r.status === "ENROLLED");
  await recordAudit({
    actorUserId: session.user.id,
    action: "SIMAT_EXPORTED",
    entityType: "admission_year",
    entityId: String(year),
    after: { year, rows: enrolled.length, format: "anexo5a-revision" },
    ipAddress: ip,
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = "Campus Lunita";
  const summary = wb.addWorksheet("Revisión", { views: [{ state: "frozen", ySplit: 1 }] });
  summary.columns = [
    { header: "Estudiante", key: "name", width: 34 },
    { header: "Documento", key: "doc", width: 18 },
    { header: "Grado", key: "grade", width: 14 },
    { header: "Estado SIMAT", key: "simat", width: 16 },
    { header: "¿Va en el archivo?", key: "ready", width: 16 },
    { header: "Errores (bloquean)", key: "errors", width: 70 },
    { header: "Advertencias (revisar)", key: "warnings", width: 70 },
  ];
  for (const r of enrolled) {
    summary.addRow({
      name: sanitizeExcelCell(`${r.studentLastName} ${r.studentFirstName}`),
      doc: sanitizeExcelCell(`${r.studentDocType} ${r.studentDocNumber}`),
      grade: r.gradeName,
      simat: r.simatStatus === "REPORTED" ? "Registrado" : r.simatStatus === "OBSERVED" ? "Con novedad" : "Por registrar",
      ready: isSimatReady(r) ? "Sí" : "No",
      errors: sanitizeExcelCell(r.simatErrors.map((e) => `${e.field}: ${e.message}`).join("\n")),
      warnings: sanitizeExcelCell(r.simatWarnings.map((w) => `${w.field}: ${w.message}`).join("\n")),
    });
  }
  summary.getRow(1).font = { bold: true };
  summary.getColumn("errors").alignment = { wrapText: true, vertical: "top" };
  summary.getColumn("warnings").alignment = { wrapText: true, vertical: "top" };

  const plain = wb.addWorksheet("Anexo 5A", { views: [{ state: "frozen", ySplit: 1 }] });
  plain.addRow([...ANEXO_5A_COLUMNS]).font = { bold: true };
  for (const r of enrolled) plain.addRow(r.anexo5a.map((v) => sanitizeExcelCell(v)));
  plain.columns.forEach((c) => {
    c.width = 14;
    c.numFmt = "@";
  });

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buffer), {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${baseName}_revision.xlsx"`,
    },
  });
}

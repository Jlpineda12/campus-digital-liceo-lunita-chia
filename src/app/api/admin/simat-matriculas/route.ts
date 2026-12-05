import { NextResponse, type NextRequest } from "next/server";
import { recordAudit } from "@/modules/core/audit/service";
import { can } from "@/modules/core/auth/permissions";
import { getRequestMeta, getSession } from "@/modules/core/auth/session";
import { SIMAT_SHEET_HEADERS, simatSheetRow } from "@/modules/matriculas/simat";
import { getSimatBoard } from "@/modules/matriculas/simat-queries";
import { sanitizeExcelCell } from "@/modules/siga/cartera/calculator";

export const dynamic = "force-dynamic";

function csvCell(v: string): string {
  const safe = sanitizeExcelCell(v);
  return /[;"\n,]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Planilla de apoyo para el cargue de matrícula 2027 en el SIMAT. Contiene
 * datos sensibles de menores: solo Secretaría (`simat.export`), sin caché y
 * con registro inmutable de quién la descargó.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return new NextResponse("No autenticado.", { status: 401 });
  if (!can(session.user.role, "simat.export")) return new NextResponse("No autorizado.", { status: 403 });

  const year = Number(req.nextUrl.searchParams.get("anio") ?? "2027");
  if (!Number.isInteger(year) || year < 2025 || year > 2035) return new NextResponse("Año inválido.", { status: 400 });
  // pendientes (por defecto): matriculados, con datos completos y aún sin registrar → lote listo para cargar.
  const scope = (["pendientes", "matriculados", "todas"] as const).find(
    (s) => s === req.nextUrl.searchParams.get("solo"),
  ) ?? "pendientes";

  const board = await getSimatBoard(year);
  const rows = board.filter((r) =>
    scope === "todas"
      ? true
      : scope === "matriculados"
        ? r.status === "ENROLLED"
        : r.status === "ENROLLED" && r.simatStatus === "PENDING" && r.missing.length === 0,
  );

  const { ip } = await getRequestMeta();
  await recordAudit({
    actorUserId: session.user.id,
    action: "SIMAT_EXPORTED",
    entityType: "admission_year",
    entityId: String(year),
    after: { year, rows: rows.length, scope, source: "matriculas", ids: rows.map((r) => r.id) },
    ipAddress: ip,
  });

  const lines = [SIMAT_SHEET_HEADERS.join(";"), ...rows.map((r) => simatSheetRow(r).map(csvCell).join(";"))];
  return new NextResponse(`﻿${lines.join("\r\n")}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="simat_${scope}_${year}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

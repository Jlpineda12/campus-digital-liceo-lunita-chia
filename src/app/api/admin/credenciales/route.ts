import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db";
import { recordAudit } from "@/modules/core/audit/service";
import { can } from "@/modules/core/auth/permissions";
import { getRequestMeta, getSession } from "@/modules/core/auth/session";
import { buildCredentialsCsv, exportFileName, sortForExport } from "@/modules/core/credentials/export";
import { parseCredentialParams } from "@/modules/core/credentials/filters";
import { getCredentialsForExport, MAX_EXPORT_ROWS } from "@/modules/core/credentials/queries";
import { resolveCredentialScope, scopeEntityId } from "@/modules/core/credentials/scope";
import { markCredentialsDelivered, resolveLoginUrl } from "@/modules/core/credentials/service";
import { CREDENTIAL_ROLE_PARAMS } from "@/modules/core/credentials/status";
import { buildCredentialsXlsx } from "@/modules/core/credentials/xlsx";

export const dynamic = "force-dynamic";

/**
 * Listado de credenciales (usuario + contraseña temporal) en CSV o Excel, con
 * los mismos filtros de /admin/credenciales. Datos de menores: solo Secretaría
 * (`credentials.manage`), sin caché y con registro de quién descargó qué.
 * Las credenciales exportadas pasan a «Entregada».
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return new NextResponse("No autenticado.", { status: 401 });
  if (!can(session.user.role, "credentials.manage")) return new NextResponse("No autorizado.", { status: 403 });

  const format = req.nextUrl.searchParams.get("formato") === "xlsx" ? "xlsx" : "csv";
  const view = parseCredentialParams((key) => req.nextUrl.searchParams.get(key));
  const scope = await resolveCredentialScope(view);
  if (!scope) return new NextResponse("No hay un año lectivo configurado.", { status: 404 });

  const rows = sortForExport(await getCredentialsForExport(scope.filters));
  const { ip, host } = await getRequestMeta();
  const loginUrl = resolveLoginUrl(host);

  await db.transaction(async (tx) => {
    const delivered = await markCredentialsDelivered(
      tx,
      rows.filter((r) => r.temporaryPassword).map((r) => r.userId),
      session.user.id,
    );
    await recordAudit(
      {
        actorUserId: session.user.id,
        action: "CREDENTIALS_EXPORTED",
        entityType: "credential_export",
        entityId: scopeEntityId(scope),
        after: {
          format,
          scope: scope.label,
          rows: rows.length,
          withTemporaryPassword: rows.filter((r) => r.temporaryPassword).length,
          markedDelivered: delivered,
          truncated: rows.length >= MAX_EXPORT_ROWS,
          userIds: rows.map((r) => r.userId),
        },
        ipAddress: ip,
      },
      tx,
    );
  });

  const fileName = exportFileName(
    ["credenciales", CREDENTIAL_ROLE_PARAMS[scope.filters.role], scope.year.year, scope.groupName ?? scope.gradeName ?? scope.filters.level],
    format,
  );
  const headers = {
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };

  if (format === "xlsx") {
    const buffer = await buildCredentialsXlsx(rows, loginUrl);
    return new NextResponse(new Uint8Array(buffer), {
      headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    });
  }
  return new NextResponse(buildCredentialsCsv(rows, loginUrl), {
    headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" },
  });
}

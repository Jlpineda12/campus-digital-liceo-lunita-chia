import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import { PrintCardsButton } from "@/components/admin/credentials/CredentialActions";
import { LunitaMark } from "@/components/brand/LunitaMark";
import { pillButtonClass } from "@/components/ui/PillButton";
import { recordAudit } from "@/modules/core/audit/service";
import { requirePermission } from "@/modules/core/auth/guards";
import { getRequestMeta } from "@/modules/core/auth/session";
import { groupRowsForPrint, sortForExport } from "@/modules/core/credentials/export";
import { credentialParamsFromRecord, credentialParamsToSearch } from "@/modules/core/credentials/filters";
import { getCredentialsForExport, MAX_EXPORT_ROWS } from "@/modules/core/credentials/queries";
import { resolveCredentialScope, scopeEntityId } from "@/modules/core/credentials/scope";
import { resolveLoginUrl } from "@/modules/core/credentials/service";

export const metadata: Metadata = { title: "Fichas de credenciales" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Fichas imprimibles agrupadas por curso: nombre, grado, usuario, contraseña
 * temporal y enlace de ingreso. Cada apertura queda en la auditoría.
 */
export default async function CredentialCardsPage({ searchParams }: { searchParams: SearchParams }) {
  const actor = await requirePermission("credentials.manage");
  const params = credentialParamsFromRecord(await searchParams);
  const scope = await resolveCredentialScope(params);
  const backHref = `/admin/credenciales${credentialParamsToSearch(params, { page: 1 })}`;

  if (!scope) {
    return (
      <div className="card py-12 text-center text-sm text-muted">
        No hay un año lectivo configurado. Créalo en Estructura académica.
      </div>
    );
  }

  const all = sortForExport(await getCredentialsForExport(scope.filters));
  // Solo se imprime a quien ya tiene usuario (las cuentas por aprobar no tienen contraseña aún).
  const rows = all.filter((r) => r.username && r.status !== "AWAITING");
  const skipped = all.length - rows.length;
  const buckets = groupRowsForPrint(rows);
  const { ip, host } = await getRequestMeta();
  const loginUrl = resolveLoginUrl(host);
  const withPassword = rows.filter((r) => r.temporaryPassword);

  await recordAudit({
    actorUserId: actor.id,
    action: "CREDENTIALS_EXPORTED",
    entityType: "credential_export",
    entityId: scopeEntityId(scope),
    after: {
      format: "print",
      scope: scope.label,
      rows: rows.length,
      withTemporaryPassword: withPassword.length,
      truncated: all.length >= MAX_EXPORT_ROWS,
      userIds: rows.map((r) => r.userId),
    },
    ipAddress: ip,
  });

  return (
    <div className="grid gap-5">
      <div className="no-print grid gap-3">
        <a href={backHref} className="inline-flex w-fit items-center gap-1 text-xs font-bold text-cobalt no-underline">
          <ChevronLeft className="size-4" aria-hidden /> Volver a Credenciales
        </a>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-step-3">Fichas de credenciales</h1>
            <p className="text-sm text-muted">
              {scope.label} · {rows.length} {rows.length === 1 ? "ficha" : "fichas"} en {buckets.length}{" "}
              {buckets.length === 1 ? "grupo" : "grupos"}.
              {skipped > 0 && ` ${skipped} cuentas sin aprobar no se incluyen.`}
            </p>
          </div>
          <PrintCardsButton userIds={withPassword.map((r) => r.userId)} />
        </div>
        <p className="max-w-3xl text-xs text-ink-2">
          Cada grupo empieza en una hoja nueva. Recorta las fichas y entrégalas en sobre o en mano: contienen la
          contraseña temporal, que se cambia al primer ingreso. Al imprimir, las credenciales pasan a «Entregada».
        </p>
      </div>

      {buckets.length === 0 ? (
        <div className="card py-12 text-center text-sm text-muted">
          No hay fichas para imprimir con estos filtros. Aprueba primero las cuentas pendientes.
        </div>
      ) : (
        buckets.map((bucket, index) => (
          <section
            key={bucket.key}
            aria-label={`Fichas de ${bucket.label}`}
            className={index > 0 ? "grid gap-3 print:break-before-page" : "grid gap-3"}
          >
            <div className="flex items-baseline justify-between border-b-2 border-navy pb-1">
              <h2 className="text-lg font-black text-navy">{bucket.label}</h2>
              <p className="text-xs text-muted">
                {bucket.rows[0]?.gradeName && bucket.rows[0].gradeName !== bucket.label ? `${bucket.rows[0].gradeName} · ` : ""}
                {bucket.rows.length} {bucket.rows.length === 1 ? "ficha" : "fichas"} · Año {scope.year.year}
              </p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 print:grid-cols-2 print:gap-2">
              {bucket.rows.map((row) => (
                <li
                  key={row.userId}
                  className="grid gap-2 rounded-control border border-dashed border-line-2 bg-white p-4 break-inside-avoid print:p-3"
                >
                  <div className="flex items-center gap-2.5">
                    <LunitaMark size={32} />
                    <div className="min-w-0">
                      <p className="text-[0.65rem] font-bold tracking-wide text-muted uppercase">
                        Liceo Lunita de Chía · Campus Digital
                      </p>
                      <p className="truncate text-sm font-black text-navy">
                        {row.firstName} {row.lastName}
                      </p>
                      <p className="text-xs text-ink-2">
                        {row.groupName ?? (row.role === "TEACHER" ? "Docente" : "")}
                        {row.gradeName && row.gradeName !== row.groupName ? ` · ${row.gradeName}` : ""}
                      </p>
                    </div>
                  </div>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-xs font-bold text-muted">Usuario</dt>
                    <dd>
                      <code className="font-black text-navy">{row.username}</code>
                    </dd>
                    <dt className="text-xs font-bold text-muted">Contraseña</dt>
                    <dd>
                      {row.temporaryPassword ? (
                        <code className="font-black text-cobalt">{row.temporaryPassword}</code>
                      ) : (
                        <span className="text-xs text-ink-2">La que ya definió (si la olvidó, pide una nueva)</span>
                      )}
                    </dd>
                    <dt className="text-xs font-bold text-muted">Ingresa en</dt>
                    <dd className="truncate text-xs font-semibold text-navy">{loginUrl}</dd>
                  </dl>
                  {row.temporaryPassword && (
                    <p className="text-[0.68rem] text-ink-2">
                      Contraseña temporal: el Campus pedirá cambiarla al primer ingreso. La familia entra con esta misma
                      cuenta. No la compartas.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <div className="no-print">
        <a href={backHref} className={pillButtonClass({ variant: "outline", size: "sm" })}>
          <ChevronLeft aria-hidden /> Volver a Credenciales
        </a>
      </div>
    </div>
  );
}

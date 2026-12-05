import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, Printer, Search, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ApproveAllForm,
  CredentialRowAction,
  GenerateMissingForm,
  type FilterFields,
} from "@/components/admin/credentials/CredentialActions";
import { Chip } from "@/components/ui/Chip";
import { cx } from "@/components/ui/cx";
import { pillButtonClass } from "@/components/ui/PillButton";
import { LEVEL_CODES, LEVEL_LABELS } from "@/modules/core/academic-structure/constants";
import { requirePermission } from "@/modules/core/auth/guards";
import {
  credentialParamsFromRecord,
  credentialParamsToSearch,
  LEVEL_PARAMS,
  type CredentialViewParams,
} from "@/modules/core/credentials/filters";
import { getCredentialFilterOptions, listCredentials } from "@/modules/core/credentials/queries";
import { resolveCredentialScope } from "@/modules/core/credentials/scope";
import {
  CREDENTIAL_ROLE_PARAMS,
  CREDENTIAL_ROLES,
  CREDENTIAL_STATUS_META,
  CREDENTIAL_STATUSES,
} from "@/modules/core/credentials/status";

export const metadata: Metadata = { title: "Credenciales" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const ROLE_TABS = { STUDENT: "Estudiantes", TEACHER: "Docentes" } as const;

const dateFmt = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", timeZone: "America/Bogota" });

function filterFields(view: CredentialViewParams): FilterFields {
  const fields: FilterFields = { rol: CREDENTIAL_ROLE_PARAMS[view.role] };
  if (view.year) fields.anio = String(view.year);
  if (view.level) fields.nivel = LEVEL_PARAMS[view.level];
  if (view.gradeId) fields.grado = view.gradeId;
  if (view.groupId) fields.grupo = view.groupId;
  if (view.query) fields.q = view.query;
  return fields;
}

export default async function CredencialesPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePermission("credentials.manage");
  const params = credentialParamsFromRecord(await searchParams);
  const scope = await resolveCredentialScope(params);

  if (!scope) {
    return (
      <div className="card py-12 text-center text-sm text-muted">
        No hay un año lectivo configurado. Créalo en Estructura académica.
      </div>
    );
  }

  const view: CredentialViewParams = { ...params, year: scope.year.year, groupId: scope.filters.groupId };
  const [options, list] = await Promise.all([
    getCredentialFilterOptions(scope.year.id),
    listCredentials(scope.filters, { page: view.page }),
  ]);
  const isStudents = view.role === "STUDENT";
  const href = (overrides: Partial<CredentialViewParams>) =>
    `/admin/credenciales${credentialParamsToSearch(view, { page: 1, ...overrides })}`;
  const exportQuery = credentialParamsToSearch(view, { page: 1, status: view.status });
  const printHref = `/admin/credenciales/fichas${exportQuery}`;
  const downloadHref = (format: "csv" | "xlsx") =>
    `/api/admin/credenciales${exportQuery ? `${exportQuery}&` : "?"}formato=${format}`;
  const fields = filterFields(view);
  const visibleGroups = options.groups.filter((g) => !view.level || g.levelCode === view.level);
  const startIndex = list.total === 0 ? 0 : (list.page - 1) * list.pageSize + 1;
  const endIndex = Math.min(list.page * list.pageSize, list.total);

  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <p className="kicker">Matrículas · Acceso al Campus</p>
        <h1 className="text-step-3">Credenciales</h1>
        <p className="max-w-3xl text-sm text-muted">
          Al formalizar una matrícula, la cuenta del estudiante se crea sola con su usuario, su grupo y sus cursos, y
          queda <strong className="text-navy">por aprobar</strong>. Aquí das el acceso, imprimes las fichas por curso y
          exportas los listados para el inicio de año. Las contraseñas temporales se cambian al primer ingreso.
        </p>
      </header>

      {/* Pestañas por rol */}
      <nav aria-label="Tipo de cuenta" className="flex flex-wrap gap-1.5 border-b border-line pb-3">
        {CREDENTIAL_ROLES.map((role) => (
          <Link
            key={role}
            href={href({ role, level: undefined, gradeId: undefined, groupId: undefined, status: undefined })}
            aria-current={view.role === role ? "page" : undefined}
            className={cx(
              "rounded-control border px-3 py-1.5 text-xs font-bold no-underline transition-colors",
              view.role === role ? "border-navy bg-navy text-white" : "border-line-2 bg-white text-navy hover:bg-cloud",
            )}
          >
            {ROLE_TABS[role]}
          </Link>
        ))}
      </nav>

      {/* Bandeja de aprobación */}
      {list.counts.AWAITING > 0 && (
        <section
          aria-labelledby="awaiting-title"
          className="card grid gap-3 border-purple-solid/40 bg-purple-l/40 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
        >
          <div>
            <h2 id="awaiting-title" className="text-sm font-extrabold text-navy">
              {list.counts.AWAITING === 1
                ? "1 cuenta nueva espera tu aprobación"
                : `${list.counts.AWAITING} cuentas nuevas esperan tu aprobación`}
            </h2>
            <p className="mt-1 text-xs text-ink-2">
              Se crearon al formalizar la matrícula y ya están en su grupo. Al aprobarlas se genera la contraseña
              temporal y quedan listas para imprimir la ficha.{" "}
              {view.status !== "AWAITING" && (
                <Link href={href({ status: "AWAITING" })} className="font-bold text-cobalt">
                  Ver solo las cuentas por aprobar
                </Link>
              )}
            </p>
          </div>
          <ApproveAllForm fields={fields} count={list.counts.AWAITING} printHref={printHref} />
        </section>
      )}

      {/* Filtros */}
      <section aria-label="Filtrar credenciales" className="grid gap-3">
        <form method="get" className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[8rem_10rem_minmax(0,14rem)_minmax(0,1fr)_auto]">
          {view.role !== "STUDENT" && <input type="hidden" name="rol" value={CREDENTIAL_ROLE_PARAMS[view.role]} />}
          {view.status && <input type="hidden" name="estado" value={CREDENTIAL_STATUS_META[view.status].param} />}
          <div>
            <label htmlFor="cred-year" className="field-label">
              Año
            </label>
            <select id="cred-year" name="anio" defaultValue={String(scope.year.year)} className="input min-h-10 text-sm">
              {options.years.map((y) => (
                <option key={y.id} value={y.year}>
                  {y.year}
                  {y.isCurrent ? " (en curso)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cred-level" className="field-label">
              Nivel
            </label>
            <select id="cred-level" name="nivel" defaultValue={view.level ? LEVEL_PARAMS[view.level] : ""} className="input min-h-10 text-sm">
              <option value="">Todos</option>
              {LEVEL_CODES.map((code) => (
                <option key={code} value={LEVEL_PARAMS[code]}>
                  {LEVEL_LABELS[code]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cred-group" className="field-label">
              Grado / grupo
            </label>
            <select id="cred-group" name="grupo" defaultValue={view.groupId ?? ""} className="input min-h-10 text-sm">
              <option value="">Todos los grupos</option>
              {visibleGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name === g.gradeName ? g.name : `${g.name} · ${g.gradeName}`} ({g.enrolled})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cred-q" className="field-label">
              Buscar
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                id="cred-q"
                type="search"
                name="q"
                defaultValue={view.query ?? ""}
                placeholder="Nombre, usuario o documento"
                className="input min-h-10 pl-9 text-sm"
              />
            </div>
          </div>
          <div className="flex items-end gap-2">
            <button type="submit" className={pillButtonClass({ variant: "navy", size: "sm" })}>
              Filtrar
            </button>
            {(view.level || view.groupId || view.query || view.status) && (
              <Link href={href({ level: undefined, groupId: undefined, gradeId: undefined, query: undefined, status: undefined })} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                <X aria-hidden /> Limpiar
              </Link>
            )}
          </div>
        </form>
        {!isStudents && (view.level || view.groupId) && (
          <p className="text-xs text-muted">
            Se muestran los docentes con clases o dirección de grupo en la ubicación elegida.
          </p>
        )}

        {/* Estados */}
        <nav aria-label="Filtrar por estado" className="flex flex-wrap gap-1.5">
          <Link
            href={href({ status: undefined })}
            aria-current={!view.status ? "page" : undefined}
            className={cx(
              "rounded-control border px-2.5 py-1 text-xs font-semibold no-underline",
              !view.status ? "border-navy bg-navy text-white" : "border-line-2 bg-white text-navy hover:bg-cloud",
            )}
          >
            Todas ({list.counts.all})
          </Link>
          {CREDENTIAL_STATUSES.map((status) => (
            <Link
              key={status}
              href={href({ status })}
              aria-current={view.status === status ? "page" : undefined}
              className={cx(
                "rounded-control border px-2.5 py-1 text-xs font-semibold no-underline",
                view.status === status
                  ? "border-navy bg-navy text-white"
                  : "border-line-2 bg-white text-navy hover:bg-cloud",
              )}
            >
              {CREDENTIAL_STATUS_META[status].label} ({list.counts[status]})
            </Link>
          ))}
        </nav>
      </section>

      {/* Acciones de exportación */}
      <section aria-label="Exportar e imprimir" className="card grid gap-3 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-navy">Fichas y listados · {scope.label}</h2>
            <p className="text-xs text-muted">
              Incluye usuario y contraseña temporal de quienes aún no la han cambiado. Cada descarga queda registrada en
              la auditoría.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={printHref} className={pillButtonClass({ variant: "navy", size: "sm" })}>
              <Printer aria-hidden /> Fichas para imprimir
            </a>
            <a href={downloadHref("xlsx")} className={pillButtonClass({ variant: "outline", size: "sm" })}>
              <FileSpreadsheet aria-hidden /> Excel
            </a>
            <a href={downloadHref("csv")} className={pillButtonClass({ variant: "outline", size: "sm" })}>
              <Download aria-hidden /> CSV
            </a>
          </div>
        </div>
        {list.counts.NONE > 0 && (
          <div className="border-t border-line pt-3">
            <p className="mb-2 text-xs text-ink-2">
              {list.counts.NONE === 1 ? "1 cuenta no tiene" : `${list.counts.NONE} cuentas no tienen`} usuario de acceso
              (por ejemplo, creadas antes o por carga masiva). A quien ya usa el Campus solo se le asigna usuario y
              conserva su contraseña.
            </p>
            <GenerateMissingForm fields={fields} printHref={printHref} />
          </div>
        )}
      </section>

      {/* Listado */}
      <section aria-label="Listado de credenciales" className="card table-stack-host overflow-hidden p-0">
        {list.items.length === 0 ? (
          <div className="grid gap-2 px-6 py-10 text-center">
            <p className="text-sm font-bold text-navy">No hay cuentas con estos filtros.</p>
            <p className="text-xs text-muted">
              {isStudents
                ? `Solo aparecen estudiantes matriculados en ${scope.year.year}. Cambia el año o limpia los filtros.`
                : "Prueba limpiando la búsqueda o el filtro de estado."}
            </p>
          </div>
        ) : (
          <table className="table-stack w-full text-sm">
            <caption className="sr-only">Credenciales de {scope.label}</caption>
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted uppercase">
                <th scope="col" className="px-4 py-2.5 font-bold">Nombre</th>
                <th scope="col" className="px-3 py-2.5 font-bold">Usuario</th>
                {isStudents && <th scope="col" className="px-3 py-2.5 font-bold">Grupo</th>}
                <th scope="col" className="px-3 py-2.5 font-bold">Estado</th>
                <th scope="col" className="px-4 py-2.5 text-right font-bold">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.items.map((item) => (
                <tr key={item.id} className="align-middle">
                  <td data-stack="full" className="px-4 py-3">
                    <p className="font-bold text-navy">
                      {item.lastName}, {item.firstName}
                    </p>
                    <p className="text-xs text-muted tabular">
                      {item.documentType} {item.documentNumber}
                    </p>
                  </td>
                  <td data-label="Usuario" className="px-3 py-3">
                    {item.username ? (
                      <code className="text-sm font-bold text-navy">{item.username}</code>
                    ) : (
                      <span className="text-xs text-muted">Sin usuario</span>
                    )}
                  </td>
                  {isStudents && (
                    <td data-label="Grupo" className="px-3 py-3 text-xs">
                      <span className="font-semibold text-navy">{item.groupName}</span>
                      {item.gradeName && item.gradeName !== item.groupName && (
                        <span className="text-muted"> · {item.gradeName}</span>
                      )}
                    </td>
                  )}
                  <td data-label="Estado" className="px-3 py-3">
                    <Chip tone={CREDENTIAL_STATUS_META[item.status].tone}>{CREDENTIAL_STATUS_META[item.status].label}</Chip>
                    {item.status === "DELIVERED" && item.deliveredAt && (
                      <p className="mt-1 text-[0.7rem] text-muted">Impresa el {dateFmt.format(item.deliveredAt)}</p>
                    )}
                    {item.status === "ACTIVE" && item.lastLoginAt && (
                      <p className="mt-1 text-[0.7rem] text-muted">Último ingreso: {dateFmt.format(item.lastLoginAt)}</p>
                    )}
                  </td>
                  <td data-label="Acción" data-stack="actions full" className="px-4 py-3 text-right">
                    <CredentialRowAction
                      userId={item.id}
                      fullName={`${item.firstName} ${item.lastName}`}
                      awaiting={item.status === "AWAITING"}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-bg-2/60 px-5 py-3 text-xs text-muted">
          <p className="tabular">
            Mostrando <strong className="text-navy">{startIndex}–{endIndex}</strong> de{" "}
            <strong className="text-navy">{list.total}</strong>
          </p>
          <div className="flex items-center gap-1.5">
            {list.page > 1 ? (
              <Link href={href({ page: list.page - 1 })} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                <ChevronLeft aria-hidden /> Anterior
              </Link>
            ) : null}
            <span className="px-2 font-bold text-navy tabular">
              Página {list.page} de {list.totalPages}
            </span>
            {list.page < list.totalPages ? (
              <Link href={href({ page: list.page + 1 })} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                Siguiente <ChevronRight aria-hidden />
              </Link>
            ) : null}
          </div>
        </footer>
      </section>
    </div>
  );
}

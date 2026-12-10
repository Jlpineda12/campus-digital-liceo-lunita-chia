"use client";

import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileSpreadsheet, FileWarning, ListChecks, Pencil, Search, Upload } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { PlaceSelect } from "@/components/forms/PlaceSelect";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { ADMISSION_STATUS_META } from "@/modules/matriculas/catalog";
import {
  DISABILITY_LABELS,
  DISABILITY_TYPES,
  ETHNIC_GROUPS,
  ETHNIC_LABELS,
  RESIDENCE_ZONES,
  SEX_LABELS,
  SIMAT_STATUS_META,
  SISBEN_GROUPS,
  SISBEN_LABELS,
  STUDENT_SEXES,
  VICTIM_LABELS,
  VICTIM_OPTIONS,
  ZONE_LABELS,
} from "@/modules/matriculas/simat";
import { INDIGENOUS_PEOPLES, VICTIM_TYPES } from "@/modules/matriculas/simat-anexo5a";
import {
  markSimatBatchReportedAction,
  type SimatActionState,
  updateSimatDataAction,
  updateSimatStatusAction,
} from "@/modules/matriculas/simat-actions";
import type { SimatBoardRow } from "@/modules/matriculas/simat-queries";

type Filter = "READY" | "ERRORS" | "REPORTED" | "OBSERVED" | "NOT_ENROLLED" | "ALL";

/** Igual que `isSimatReady` del servidor: matriculado, pendiente y sin errores para el SIMAT. */
const isReady = (r: SimatBoardRow) => r.status === "ENROLLED" && r.simatStatus === "PENDING" && r.simatErrors.length === 0;

const FILTERS: Array<{ key: Filter; label: string; test: (r: SimatBoardRow) => boolean }> = [
  { key: "READY", label: "Listos para cargar", test: isReady },
  { key: "ERRORS", label: "Con errores", test: (r) => r.status === "ENROLLED" && r.simatStatus === "PENDING" && r.simatErrors.length > 0 },
  { key: "REPORTED", label: "Registrados", test: (r) => r.simatStatus === "REPORTED" },
  { key: "OBSERVED", label: "Con novedad", test: (r) => r.simatStatus === "OBSERVED" },
  { key: "NOT_ENROLLED", label: "Aún sin formalizar", test: (r) => r.status !== "ENROLLED" },
  { key: "ALL", label: "Todos", test: () => true },
];

function useToast(state: SimatActionState, title: string) {
  useEffect(() => {
    if (state.status === "success" && state.message) emitToast({ title, description: state.message, tone: "success" });
    if (state.status === "error" && state.message) emitToast({ title: "No se guardó", description: state.message, tone: "error" });
  }, [state, title]);
}

/**
 * Registro en el SIMAT por lotes: cada matrícula formalizada con datos
 * completos queda "lista"; Secretaría descarga el lote, lo sube al SIMAT y
 * marca a todos como registrados de una vez.
 */
export function SimatBoard({
  rows,
  year,
  reportWindow,
}: {
  rows: SimatBoardRow[];
  year: number;
  reportWindow: { opens: string; closes: string; menCut: string };
}) {
  const ready = rows.filter(isReady);
  const [filter, setFilter] = useState<Filter>(ready.length > 0 ? "READY" : "ALL");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [batchState, batchAction, batchPending] = useActionState<SimatActionState, FormData>(markSimatBatchReportedAction, {
    status: "idle",
  });
  useToast(batchState, "SIMAT actualizado");

  const active = FILTERS.find((f) => f.key === filter)!;
  const q = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) => active.test(r) && (!q || `${r.studentFirstName} ${r.studentLastName} ${r.studentDocNumber} ${r.gradeName}`.toLowerCase().includes(q)),
  );

  return (
    <div className="grid gap-5">
      <ol className="grid gap-3 md:grid-cols-4">
        {[
          { icon: Pencil, title: "1. Corrige errores", text: "El Campus valida cada matrícula con las reglas del SIMAT; lo que tiene errores no entra al archivo." },
          { icon: Download, title: "2. Descarga el .zip", text: `${ready.length} matrícula(s) listas en el Anexo 5A oficial (CSV dentro de .zip).` },
          { icon: Upload, title: "3. Cárgalo en el SIMAT", text: "Administración → Cargue de datos → Anexo 5A, año lectivo " + year + "." },
          { icon: ListChecks, title: "4. Marca registrados", text: "Revisa «Información de archivos» en el SIMAT y confirma el lote aquí." },
        ].map((s) => (
          <li key={s.title} className="card grid gap-1 bg-white">
            <s.icon className="size-5 text-cobalt" aria-hidden />
            <p className="text-sm font-extrabold text-navy">{s.title}</p>
            <p className="text-xs text-muted">{s.text}</p>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-navy px-5 py-4 text-white">
        <p className="text-sm">
          <strong className="text-white">Ventana de referencia (calendario A):</strong> del {reportWindow.opens} al {reportWindow.closes} · corte MEN{" "}
          {reportWindow.menCut}. Confirma las fechas exactas con la Secretaría de Educación de Chía.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/admin/simat-matriculas?anio=${year}&formato=zip`}
            className={`${pillButtonClass({ variant: "yellow", size: "sm" })} no-underline ${ready.length === 0 ? "pointer-events-none opacity-50" : ""}`}
            aria-disabled={ready.length === 0}
          >
            <Download className="size-4" aria-hidden /> Archivo SIMAT .zip ({ready.length})
          </a>
          <a href={`/api/admin/simat-matriculas?anio=${year}&formato=xlsx`} className="inline-flex items-center gap-1 rounded-pill border border-white/30 px-3 py-1.5 text-xs font-bold text-white no-underline hover:bg-white/10">
            <FileSpreadsheet className="size-3.5" aria-hidden /> Revisión en Excel
          </a>
          <a href="https://www.sistemamatriculas.gov.co" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-pill border border-white/30 px-3 py-1.5 text-xs font-bold text-white no-underline hover:bg-white/10">
            Abrir SIMAT <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted">
        El .zip trae el Anexo 5A de colegios privados: 50 columnas en el orden oficial del MEN, códigos DANE de
        municipios y sin datos de contacto (Directiva 11 de 2008). Solo incluye matrículas formalizadas, pendientes y
        sin errores. Tras el primer cargue, revisa en el SIMAT el reporte de registros exitosos y con error.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-pill px-3 py-1 text-xs font-bold ${filter === f.key ? "bg-navy text-white" : "bg-bg-2 text-navy hover:bg-cloud"}`}
            >
              {f.label} <span className="tabular opacity-70">{rows.filter(f.test).length}</span>
            </button>
          ))}
        </div>
        <label className="relative ml-auto min-w-0 flex-[1_1_14rem] sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <span className="sr-only">Buscar estudiante</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nombre, documento o grado" className="input min-h-10 pl-9 text-sm" />
        </label>
      </div>

      <form action={batchAction} className="card overflow-hidden bg-white p-0">
        {filter === "READY" && visible.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-green-l/30 px-4 py-3">
            <p className="text-xs text-ink-2">
              ¿Ya subiste el archivo al SIMAT y quedó aceptado? Marca el lote como registrado (los seleccionados).
            </p>
            <button type="submit" disabled={batchPending} className={pillButtonClass({ variant: "navy", size: "sm" })}>
              <CheckCircle2 className="size-4" aria-hidden /> {batchPending ? "Guardando…" : "Marcar como registrados"}
            </button>
          </div>
        )}
        {visible.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">No hay estudiantes en este filtro.</p>
        ) : (
          <ul className="divide-y divide-line">
            {visible.map((r) => (
              <li key={r.id} className="grid gap-2 px-4 py-3">
                <div className="flex flex-wrap items-start gap-3">
                  {filter === "READY" && (
                    <input type="checkbox" name="applicationId" value={r.id} defaultChecked className="mt-0.5 size-5 shrink-0 accent-[var(--color-cobalt)]" aria-label={`Incluir a ${r.studentFirstName} ${r.studentLastName}`} />
                  )}
                  <div className="min-w-0 flex-[1_1_16rem]">
                    <p className="font-bold text-navy">
                      {r.studentLastName} {r.studentFirstName}
                    </p>
                    <p className="text-xs text-muted">
                      {r.studentDocType} {r.studentDocNumber} · {r.gradeName}
                      {r.groupName ? ` (${r.groupName})` : ""} · grado SIMAT {r.gradeSimatCode} ·{" "}
                      {r.applicationType === "NEW" ? "Nuevo" : "Antiguo"}
                    </p>
                    {r.status === "ENROLLED" && r.simatStatus === "PENDING" && <IssueList row={r} />}
                    {r.simatNote && <p className="mt-1 text-xs text-ink-2">Nota: {r.simatNote}</p>}
                    {r.simatReportedAt && (
                      <p className="mt-1 text-xs text-green-solid">
                        Registrado por {r.simatReportedByName ?? "Secretaría"} el{" "}
                        {r.simatReportedAt.toLocaleDateString("es-CO", { timeZone: "America/Bogota" })}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Chip tone={ADMISSION_STATUS_META[r.status].tone}>{ADMISSION_STATUS_META[r.status].label}</Chip>
                    <Chip tone={SIMAT_STATUS_META[r.simatStatus].tone}>{SIMAT_STATUS_META[r.simatStatus].label}</Chip>
                    <button type="button" onClick={() => setEditing(editing === r.id ? null : r.id)} aria-expanded={editing === r.id} className="min-h-8 rounded-control border border-line-2 px-3 py-1 text-xs font-bold text-navy hover:bg-cloud">
                      {editing === r.id ? "Cerrar" : "Gestionar"}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </form>

      {editing && (() => {
        const row = rows.find((r) => r.id === editing);
        return row ? <ManagePanel key={row.id} row={row} onClose={() => setEditing(null)} /> : null;
      })()}
    </div>
  );
}

function ManagePanel({ row, onClose }: { row: SimatBoardRow; onClose: () => void }) {
  const [dataState, dataAction, savingData] = useActionState<SimatActionState, FormData>(updateSimatDataAction, { status: "idle" });
  const [statusState, statusAction, savingStatus] = useActionState<SimatActionState, FormData>(updateSimatStatusAction, { status: "idle" });
  useToast(dataState, "Datos SIMAT");
  useToast(statusState, "Estado SIMAT");
  const panelRef = useRef<HTMLElement>(null);
  // El panel se abre debajo de la lista: en pantallas pequeñas lo trae a la vista.
  useEffect(() => {
    panelRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  const placeStyle = { labelClass: "text-xs font-bold text-muted", inputClass: "input mt-1 min-h-10 text-sm", showOptional: false } as const;
  const sel = (name: string, value: string | null, options: readonly string[], labels: Record<string, string>, label: string) => (
    <label className="grid gap-1 text-xs font-bold text-muted">
      {label}
      <select name={name} defaultValue={value ?? ""} className="input min-h-10 text-sm">
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>{labels[o]}</option>
        ))}
      </select>
    </label>
  );
  const txt = (name: string, value: string | null, label: string, type = "text") => (
    <label className="grid gap-1 text-xs font-bold text-muted">
      {label}
      <input name={name} type={type} defaultValue={value ?? ""} className="input min-h-10 text-sm" />
    </label>
  );

  return (
    <section ref={panelRef} className="card grid scroll-mt-24 gap-5 border-cobalt/30 bg-white" aria-label={`Gestionar SIMAT de ${row.studentFirstName}`}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-muted uppercase">Datos SIMAT · solo Secretaría</p>
          <h2 className="text-lg font-black text-navy">
            {row.studentLastName} {row.studentFirstName}
          </h2>
        </div>
        <button type="button" onClick={onClose} className="rounded-control px-3 py-1.5 text-xs font-bold text-muted hover:bg-cloud">
          Cerrar
        </button>
      </header>

      <form action={dataAction} className="grid gap-4">
        <input type="hidden" name="applicationId" value={row.id} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {txt("studentBirthDate", row.studentBirthDate, "Fecha de nacimiento", "date")}
          {sel("studentSex", row.studentSex, STUDENT_SEXES, SEX_LABELS, "Sexo")}
          {txt("birthCountry", row.birthCountry, "País de nacimiento")}
          <PlaceSelect
            idBase={`${row.id}-birth`}
            departmentName="birthDepartment"
            municipalityName="birthMunicipality"
            departmentLabel="Departamento de nacimiento"
            municipalityLabel="Municipio de nacimiento"
            defaultDepartment={row.birthDepartment}
            defaultMunicipality={row.birthMunicipality}
            {...placeStyle}
          />
          <PlaceSelect
            idBase={`${row.id}-issue`}
            municipalityName="docIssuePlace"
            departmentLabel="Expedición del documento (depto.)"
            municipalityLabel="Municipio de expedición"
            defaultMunicipality={row.docIssuePlace}
            {...placeStyle}
          />
          <PlaceSelect
            idBase={`${row.id}-res`}
            municipalityName="residenceMunicipality"
            departmentLabel="Departamento de residencia"
            municipalityLabel="Municipio de residencia"
            defaultMunicipality={row.residenceMunicipality}
            {...placeStyle}
          />
          {sel("residenceZone", row.residenceZone, RESIDENCE_ZONES, ZONE_LABELS, "Zona")}
          <label className="grid gap-1 text-xs font-bold text-muted">
            Estrato
            <select name="socioeconomicStratum" defaultValue={row.socioeconomicStratum ?? ""} className="input min-h-10 text-sm">
              <option value="">—</option>
              {[1, 2, 3, 4, 5, 6].map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </label>
          {sel("sisbenGroup", row.sisbenGroup, SISBEN_GROUPS, SISBEN_LABELS, "Sisbén IV")}
          {txt("studentEps", row.studentEps, "EPS")}
          {txt("studentBloodType", row.studentBloodType, "RH")}
          {sel("ethnicGroup", row.ethnicGroup, ETHNIC_GROUPS, ETHNIC_LABELS, "Grupo étnico")}
          {sel("disabilityType", row.disabilityType, DISABILITY_TYPES, DISABILITY_LABELS, "Discapacidad")}
          {sel("conflictVictim", row.conflictVictim, VICTIM_OPTIONS, VICTIM_LABELS, "Víctima del conflicto")}
          {sel("conflictVictimType", row.conflictVictimType, VICTIM_TYPES.map(([c]) => c), Object.fromEntries(VICTIM_TYPES), "Tipo de víctima (si aplica)")}
          {sel("indigenousPeopleCode", row.indigenousPeopleCode, INDIGENOUS_PEOPLES.map(([c]) => c), Object.fromEntries(INDIGENOUS_PEOPLES), "Pueblo indígena (si aplica)")}
          <PlaceSelect
            idBase={`${row.id}-disp`}
            municipalityName="displacementPlace"
            departmentLabel="Depto. expulsor (desplazados)"
            municipalityLabel="Municipio expulsor"
            defaultMunicipality={row.displacementPlace}
            {...placeStyle}
          />
          {sel("simatRepeating", row.simatRepeating, ["S", "N"], { S: "Sí, repite el grado", N: "No repite" }, "Repitente (vacío = automático)")}
          {sel(
            "simatPrevYearStatus",
            row.simatPrevYearStatus,
            ["1", "2", "0"],
            { "1": "Aprobó", "2": "Reprobó", "0": "No estudió" },
            "Año anterior (vacío = automático)",
          )}
        </div>
        <IssueList row={row} expanded />
        <div>
          <button type="submit" disabled={savingData} className={pillButtonClass({ variant: "navy", size: "sm" })}>
            {savingData ? "Guardando…" : "Guardar datos"}
          </button>
        </div>
      </form>

      <form action={statusAction} className="grid gap-3 border-t border-line pt-4 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] md:items-end">
        <input type="hidden" name="applicationId" value={row.id} />
        <label className="grid gap-1 text-xs font-bold text-muted">
          Estado en el SIMAT
          <select name="simatStatus" defaultValue={row.simatStatus} className="input min-h-10 text-sm">
            {(Object.keys(SIMAT_STATUS_META) as Array<keyof typeof SIMAT_STATUS_META>).map((k) => (
              <option key={k} value={k}>{SIMAT_STATUS_META[k].label}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-bold text-muted">
          Nota (obligatoria si hay novedad)
          <input name="note" defaultValue={row.simatNote} placeholder="Ej. Sigue activo en el SIMAT de su colegio anterior" className="input min-h-10 text-sm" />
        </label>
        <button type="submit" disabled={savingStatus} className={pillButtonClass({ variant: "navy", size: "sm" })}>
          {savingStatus ? "Guardando…" : "Actualizar estado"}
        </button>
      </form>
    </section>
  );
}

/** Errores (bloquean el archivo) y advertencias (revisar) del Anexo 5A. */
function IssueList({ row, expanded = false }: { row: SimatBoardRow; expanded?: boolean }) {
  const limit = expanded ? Infinity : 3;
  const errors = row.simatErrors.slice(0, limit);
  const warnings = row.simatWarnings.slice(0, expanded ? Infinity : Math.max(0, limit - errors.length));
  const hidden = row.simatErrors.length + row.simatWarnings.length - errors.length - warnings.length;
  if (errors.length === 0 && warnings.length === 0) {
    return expanded ? <p className="text-xs font-semibold text-green-solid">Sin errores para el SIMAT.</p> : null;
  }
  return (
    <ul className="mt-1 grid gap-0.5 text-xs">
      {errors.map((e, i) => (
        <li key={`e${i}`} className="flex items-start gap-1 font-semibold text-red-solid">
          <FileWarning className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="sr-only">Error: </span>
            {e.field}: {e.message}
          </span>
        </li>
      ))}
      {warnings.map((w, i) => (
        <li key={`w${i}`} className="flex items-start gap-1 text-orange-solid">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="sr-only">Advertencia: </span>
            {w.field}: {w.message}
          </span>
        </li>
      ))}
      {hidden > 0 && <li className="text-muted">y {hidden} más (abre «Gestionar»).</li>}
    </ul>
  );
}

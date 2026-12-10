"use client";

import { useMemo, useState } from "react";
import { DIVIPOLA_DEPARTMENTS, DIVIPOLA_MUNICIPALITIES } from "@/modules/matriculas/divipola-data";
import { placeLabel, resolveMunicipality } from "@/modules/matriculas/divipola";

/**
 * Departamento → municipio con la DIVIPOLA oficial del DANE. Lo que se guarda
 * coincide con los códigos que pide el SIMAT, sin errores de ortografía.
 *
 * - Con `departmentName`: el departamento y el municipio se envían por separado
 *   ("CUNDINAMARCA" / "CHÍA"), como el lugar de nacimiento.
 * - Sin `departmentName`: el municipio se envía como "CHÍA, CUNDINAMARCA" para
 *   que no se confunda con otro municipio del mismo nombre.
 */
export function PlaceSelect({
  idBase,
  municipalityName,
  departmentName,
  municipalityLabel,
  departmentLabel = "Departamento",
  defaultMunicipality,
  defaultDepartment,
  required = false,
  disabled = false,
  error,
  labelClass = "field-label",
  inputClass = "input mt-1 min-h-11 text-sm",
  showOptional = true,
}: {
  idBase: string;
  municipalityName: string;
  departmentName?: string;
  municipalityLabel: string;
  departmentLabel?: string;
  defaultMunicipality?: string | null;
  defaultDepartment?: string | null;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  labelClass?: string;
  inputClass?: string;
  showOptional?: boolean;
}) {
  const initial = useMemo(() => resolveMunicipality(defaultMunicipality, defaultDepartment), [defaultMunicipality, defaultDepartment]);
  const [dept, setDept] = useState<string>(() => {
    if (initial.ok) return initial.code.slice(0, 2);
    const byName = DIVIPOLA_DEPARTMENTS.find(([, n]) => n.toLowerCase() === (defaultDepartment ?? "").trim().toLowerCase());
    return byName?.[0] ?? "";
  });
  const [mun, setMun] = useState<string>(initial.ok ? initial.code : "");
  const unresolved = !initial.ok && initial.reason !== "EMPTY" ? defaultMunicipality : null;

  const options = useMemo(() => (dept ? DIVIPOLA_MUNICIPALITIES.filter(([code]) => code.startsWith(dept)) : []), [dept]);
  const deptOfficial = DIVIPOLA_DEPARTMENTS.find(([c]) => c === dept)?.[1] ?? "";
  const munValue = (code: string) => {
    const name = DIVIPOLA_MUNICIPALITIES.find(([c]) => c === code)?.[1] ?? "";
    return departmentName ? name : placeLabel(code);
  };

  const mark = (isRequired: boolean) =>
    isRequired ? (
      <span className="text-red-solid" aria-hidden>
        {" "}*
      </span>
    ) : showOptional ? (
      <span className="font-semibold text-muted normal-case"> (opcional)</span>
    ) : null;

  const munId = `${idBase}-mun`;
  const errId = `${munId}-err`;
  const noteId = `${munId}-note`;

  return (
    <>
      <div>
        <label htmlFor={`${idBase}-dep`} className={labelClass}>
          {departmentLabel}
          {mark(required)}
        </label>
        <select
          id={`${idBase}-dep`}
          name={departmentName}
          value={departmentName ? deptOfficial : dept}
          onChange={(e) => {
            const code = departmentName
              ? (DIVIPOLA_DEPARTMENTS.find(([, n]) => n === e.target.value)?.[0] ?? "")
              : e.target.value;
            setDept(code);
            // Bogotá es a la vez departamento y municipio: se elige sola.
            setMun(code === "11" ? "11001" : "");
          }}
          required={required}
          disabled={disabled}
          className={inputClass}
        >
          <option value="">Selecciona…</option>
          {DIVIPOLA_DEPARTMENTS.map(([code, name]) => (
            <option key={code} value={departmentName ? name : code}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={munId} className={labelClass}>
          {municipalityLabel}
          {mark(required)}
        </label>
        <select
          id={munId}
          name={municipalityName}
          value={mun ? munValue(mun) : ""}
          onChange={(e) => {
            const found = options.find(([code]) => munValue(code) === e.target.value);
            setMun(found?.[0] ?? "");
          }}
          required={required}
          // Sin departamento queda vacío pero habilitado, para que `required` lo valide.
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error ? errId : null, unresolved ? noteId : null].filter(Boolean).join(" ") || undefined}
          data-label={municipalityLabel}
          className={inputClass}
        >
          <option value="">{dept ? "Selecciona…" : "Primero el departamento"}</option>
          {options.map(([code, name]) => (
            <option key={code} value={munValue(code)}>
              {name}
            </option>
          ))}
        </select>
        {unresolved && !mun && (
          <p id={noteId} className="mt-1 text-xs font-semibold text-orange-solid">
            Valor anterior no reconocido: «{unresolved}». Elígelo de la lista.
          </p>
        )}
        {error && (
          <p id={errId} className="mt-1 text-xs font-semibold text-red-solid">
            {error}
          </p>
        )}
      </div>
    </>
  );
}

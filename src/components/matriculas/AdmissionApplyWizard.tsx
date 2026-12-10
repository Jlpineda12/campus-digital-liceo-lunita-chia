"use client";

import { PlaceSelect } from "@/components/forms/PlaceSelect";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calculator,
  CalendarClock,
  Check,
  ClipboardList,
  CreditCard,
  Info,
  Lock,
  Pencil,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import { DOCUMENT_TYPE_LABELS, DOCUMENT_TYPES } from "@/modules/core/academic-structure/constants";
import type { AdmissionActionState } from "@/modules/matriculas/actions";
import {
  ADMISSION_DOC_DELIVERY_LABELS,
  ADMISSION_DOCUMENTS,
  calculateAdmissionFees,
  formatCop,
} from "@/modules/matriculas/catalog";
import {
  daysUntil,
  EARLY_BIRD_DEADLINE_2027,
  earlyBirdAtSubmission,
} from "@/modules/matriculas/discount-policy";
import type { PublicGradeOption } from "@/modules/matriculas/queries";
import type { RenewalPrefill } from "@/modules/matriculas/renewal-prefill";
import { RenewalPrefillPanel } from "./RenewalPrefillPanel";
import {
  DISABILITY_LABELS,
  DISABILITY_TYPES,
  ETHNIC_GROUPS,
  ETHNIC_LABELS,
  RESIDENCE_ZONES,
  SEX_LABELS,
  SISBEN_GROUPS,
  SISBEN_LABELS,
  STUDENT_SEXES,
  VICTIM_LABELS,
  VICTIM_OPTIONS,
  ZONE_LABELS,
} from "@/modules/matriculas/simat";

const STEPS = [
  { title: "Grado", heading: "¿Para quién es la matrícula 2027?" },
  { title: "Estudiante", heading: "Datos del estudiante" },
  { title: "Acudiente", heading: "Acudiente y responsable de pagos" },
  { title: "Documentos", heading: "Documentos de identidad" },
  { title: "Beneficios", heading: "Descuentos 2027" },
  { title: "Revisar", heading: "Revisa y radica tu solicitud" },
] as const;
const LAST = STEPS.length - 1;

const DEADLINE_LABEL = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
}).format(new Date(`${EARLY_BIRD_DEADLINE_2027}T12:00:00Z`));

const DATE_LABEL = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Mensajes a la medida para los campos donde el genérico no basta. */
const MISSING_MESSAGES: Record<string, string> = {
  targetGradeId: "Elige el grado que cursará el estudiante en 2027.",
  studentFirstName: "Escribe los nombres del estudiante.",
  studentLastName: "Escribe los apellidos del estudiante.",
  studentDocNumber: "Escribe el número de documento del estudiante.",
  studentBirthDate: "Indica la fecha de nacimiento del estudiante.",
  guardianFirstName: "Escribe tus nombres.",
  guardianLastName: "Escribe tus apellidos.",
  guardianDocNumber: "Escribe tu número de documento.",
  guardianPhone: "Escribe un celular donde podamos contactarte.",
  guardianEmail: "Escribe tu correo electrónico.",
  siblingDocNumber: "Escribe el documento del hermano(a) que ya estudia en el Liceo.",
  habeasDataAccepted: "Para radicar debes autorizar el tratamiento de datos (Ley 1581).",
  doc_registro_civil: "Adjunta el Registro Civil o la Tarjeta de Identidad del estudiante.",
  doc_documento_acudiente: "Adjunta tu documento de identidad (cédula).",
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;

type Control = HTMLInputElement | HTMLSelectElement;

/** Traduce el estado de validez nativo a un mensaje claro en español. */
function messageFor(el: Control): string {
  const label = el.dataset.label ?? "este campo";
  const v = el.validity;
  if (v.valueMissing) {
    if (MISSING_MESSAGES[el.name]) return MISSING_MESSAGES[el.name]!;
    return el instanceof HTMLSelectElement ? `Elige una opción en «${label}».` : `Completa «${label}».`;
  }
  if (v.tooShort && el instanceof HTMLInputElement) {
    return `«${label}» debe tener al menos ${el.minLength} caracteres.`;
  }
  if (v.typeMismatch && el.type === "email") return "Escribe un correo válido, por ejemplo nombre@correo.com.";
  if (v.rangeOverflow && el.type === "date") return "La fecha de nacimiento no puede ser posterior a hoy.";
  if (v.rangeUnderflow && el.type === "date") return "Revisa el año de la fecha de nacimiento.";
  if (v.patternMismatch) return el.title || `Revisa «${label}».`;
  if (v.customError) return el.validationMessage;
  return `Revisa «${label}».`;
}

interface A11yProps {
  id: string;
  "data-label": string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

/** Envoltura de campo: etiqueta, ayuda y error asociados por `aria-describedby`. */
function Field({
  id,
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: (a11y: A11yProps) => ReactNode;
}) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(" ");
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
        {required ? (
          <span className="text-red-solid" aria-hidden>
            {" "}*
          </span>
        ) : (
          <span className="font-semibold text-muted normal-case"> (opcional)</span>
        )}
      </label>
      {children({
        id,
        "data-label": label,
        "aria-describedby": describedBy || undefined,
        "aria-invalid": error ? true : undefined,
      })}
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs leading-relaxed text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="mt-1 flex items-start gap-1 text-xs font-bold text-red-solid">
          <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </div>
  );
}

interface SummaryRow {
  label: string;
  value: string;
}
type Summary = Record<"grade" | "student" | "guardian" | "documents" | "benefits", SummaryRow[]>;

/**
 * Asistente de solicitud de matrícula (Etapa 1 de 4) en 5 pasos. Todos los
 * pasos viven en el mismo `<form>` (los ocultos también se envían). Cada paso
 * se valida antes de avanzar con mensajes en español junto al campo, y el
 * último paso muestra un resumen editable antes de radicar.
 * Los descuentos NO se autodeclaran: pronto pago depende de la fecha y
 * hermanos se verifica en servidor.
 */
export function AdmissionApplyWizard({
  grades,
  today,
  createAction,
  createState,
  creating,
}: {
  grades: PublicGradeOption[];
  today: string;
  createAction: (formData: FormData) => void;
  createState: AdmissionActionState;
  creating: boolean;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  /** Errores visibles por campo, con el paso donde vive el campo (para el resumen de errores). */
  const [fieldErrors, setFieldErrors] = useState<Record<string, { message: string; step: number }>>({});
  const errors = useMemo(
    () => Object.fromEntries(Object.entries(fieldErrors).map(([k, v]) => [k, v.message])) as Record<string, string>,
    [fieldErrors],
  );
  const [summary, setSummary] = useState<Summary | null>(null);

  const [applicationType, setApplicationType] = useState<"NEW" | "RENEWAL">("NEW");
  // Precarga de renovación (documento del estudiante + del acudiente, sin cuenta).
  const [renewal, setRenewal] = useState<RenewalPrefill | null>(null);
  const [selectedGradeId, setSelectedGradeId] = useState<string>(grades[0]?.id ?? "");
  const [claimsSibling, setClaimsSibling] = useState(false);
  /** Nombre del archivo elegido por documento esencial (para confirmarlo en pantalla). */
  const [fileNames, setFileNames] = useState<Record<string, string>>({});
  /** «Lo subo después» (ONLINE) o «Lo entrego en físico» (PHYSICAL) por documento no esencial. */
  const [deliveries, setDeliveries] = useState<Record<string, "ONLINE" | "PHYSICAL">>({});
  const [, startSubmit] = useTransition();

  const earlyBirdOpen = earlyBirdAtSubmission(today) === "ELIGIBLE";
  const daysLeft = daysUntil(today);
  const prefill = (value: string | null | undefined, fallback = "") =>
    applicationType === "RENEWAL" ? value ?? fallback : fallback;

  const selectedGrade = useMemo(
    () => grades.find((g) => g.id === selectedGradeId) ?? grades[0],
    [grades, selectedGradeId],
  );
  const gradesByLevel = useMemo(() => {
    const groups = new Map<string, PublicGradeOption[]>();
    for (const g of grades) groups.set(g.levelName, [...(groups.get(g.levelName) ?? []), g]);
    return [...groups.entries()];
  }, [grades]);
  const requiredDocs = useMemo(
    () => ADMISSION_DOCUMENTS.filter((d) => d.requiredFor.includes(selectedGrade?.levelCode ?? "PRIMARIA")),
    [selectedGrade],
  );
  const essentialDocs = useMemo(() => ADMISSION_DOCUMENTS.filter((d) => d.essential), []);
  const laterDocs = useMemo(() => requiredDocs.filter((d) => !d.essential), [requiredDocs]);

  /** Valida tamaño en el navegador (el servidor vuelve a validar tamaño y contenido real). */
  function onFilePicked(docKey: string, input: HTMLInputElement) {
    const file = input.files?.[0];
    input.setCustomValidity(
      file && file.size > MAX_FILE_BYTES ? "El archivo pesa más de 5 MB. Elige uno más liviano o toma una foto." : "",
    );
    setFileNames((prev) => ({ ...prev, [docKey]: file?.name ?? "" }));
    const name = input.name;
    if (input.checkValidity()) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    } else {
      setFieldErrors((prev) => ({ ...prev, [name]: { message: input.validationMessage, step: 3 } }));
    }
  }
  const fees = useMemo(
    () =>
      calculateAdmissionFees({
        levelCode: selectedGrade?.levelCode ?? "PRIMARIA",
        hasEarlyBirdDiscount: earlyBirdOpen,
        hasSiblingDiscount: claimsSibling,
      }),
    [selectedGrade, earlyBirdOpen, claimsSibling],
  );

  const section = (index: number) => formRef.current?.querySelector<HTMLElement>(`[data-step="${index}"]`) ?? null;

  function focusStepHeading(index: number) {
    requestAnimationFrame(() => {
      const heading = section(index)?.querySelector<HTMLElement>("h2");
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      heading?.focus({ preventScroll: true });
    });
  }

  /** Valida un paso: guarda los errores de sus campos y enfoca el primero inválido. */
  function validateStep(index: number): boolean {
    const el = section(index);
    if (!el) return true;
    const fields = [...el.querySelectorAll<Control>("input[name], select[name]")].filter((f) => !f.disabled);
    const found: Record<string, { message: string; step: number }> = {};
    for (const f of fields) {
      if (!f.checkValidity() && !found[f.name]) found[f.name] = { message: messageFor(f), step: index };
    }
    setFieldErrors((prev) => {
      const next = { ...prev };
      for (const f of fields) delete next[f.name];
      return { ...next, ...found };
    });
    const firstInvalid = fields.find((f) => found[f.name]);
    if (firstInvalid) {
      setStep(index);
      requestAnimationFrame(() => {
        firstInvalid.focus();
        firstInvalid.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return false;
    }
    return true;
  }

  function readSummary() {
    const form = formRef.current;
    if (!form) return;
    const value = (name: string) => {
      const el = form.elements.namedItem(name);
      if (el instanceof HTMLSelectElement) return el.value ? el.selectedOptions[0]?.text ?? "" : "";
      if (el instanceof HTMLInputElement) return el.value.trim();
      return "";
    };
    const birth = value("studentBirthDate");
    const rows = (list: Array<[string, string]>) =>
      list.map(([label, v]) => ({ label, value: v || "Sin informar" }));
    setSummary({
      grade: rows([
        ["Tipo de solicitud", applicationType === "RENEWAL" ? "Renovación" : "Familia nueva"],
        ["Grado 2027", selectedGrade ? `${selectedGrade.name} · ${selectedGrade.levelName}` : ""],
      ]),
      student: rows([
        ["Nombre completo", `${value("studentFirstName")} ${value("studentLastName")}`.trim()],
        ["Documento", `${value("studentDocType")} ${value("studentDocNumber")}`.trim()],
        ["Fecha de nacimiento", birth ? DATE_LABEL.format(new Date(`${birth}T12:00:00Z`)) : ""],
        ["Vive en", [value("residenceMunicipality"), value("residenceZone")].filter(Boolean).join(" · zona ")],
        ["Estrato y Sisbén", [value("socioeconomicStratum"), value("sisbenGroup")].filter(Boolean).join(" · ")],
        ["EPS", value("studentEps")],
      ]),
      documents: [
        ...essentialDocs.map((d) => ({ label: d.label, value: fileNames[d.key] ? `Adjunto: ${fileNames[d.key]}` : "Sin informar" })),
        ...laterDocs.map((d) => ({ label: d.label, value: ADMISSION_DOC_DELIVERY_LABELS[deliveries[d.key] ?? "ONLINE"] })),
      ],
      guardian: rows([
        ["Nombre completo", `${value("guardianFirstName")} ${value("guardianLastName")}`.trim()],
        ["Documento", `${value("guardianDocType")} ${value("guardianDocNumber")}`.trim()],
        ["Celular", value("guardianPhone")],
        ["Correo", value("guardianEmail")],
        ["Dirección", value("address")],
      ]),
      benefits: rows([
        ["Pronto pago", earlyBirdOpen ? `Sí, si pagas hasta el ${DEADLINE_LABEL}` : "No aplica (fecha vencida)"],
        [
          "Hermanos en el Liceo",
          claimsSibling ? `Solicitado${value("siblingDocNumber") ? ` · doc. ${value("siblingDocNumber")}` : ""}` : "No",
        ],
      ]),
    });
  }

  function goTo(target: number) {
    if (target < 0 || target > LAST || target === step) return;
    if (target < step) {
      setStep(target);
      focusStepHeading(target);
      return;
    }
    for (let s = step; s < target; s++) {
      if (!validateStep(s)) return;
    }
    if (target === LAST) readSummary();
    setStep(target);
    setReached((r) => Math.max(r, target));
    focusStepHeading(target);
  }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    // Enter en un campo avanza de paso en lugar de enviar un formulario incompleto.
    const target = event.target as HTMLElement;
    if (event.key === "Enter" && target.tagName === "INPUT" && step < LAST) {
      event.preventDefault();
      goTo(step + 1);
    }
  }

  /** Al corregir un campo marcado, su error desaparece en cuanto queda válido. */
  function onFieldChange(event: FormEvent<HTMLFormElement>) {
    const el = event.target as Control;
    if (!el.name || !errors[el.name]) return;
    if (el.checkValidity()) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[el.name];
        return next;
      });
    }
  }

  /**
   * Envío manual (sin `action=` en el form): así React no vacía el formulario
   * si el servidor devuelve un error, y la familia no pierde lo escrito.
   */
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    for (let s = 0; s <= LAST; s++) {
      if (!validateStep(s)) return;
    }
    const data = new FormData(event.currentTarget);
    startSubmit(() => createAction(data));
  }

  // Error del servidor: se muestra junto al campo y se abre el paso donde está.
  useEffect(() => {
    if (createState.status !== "error" || !createState.field || !createState.message) return;
    const field = createState.field;
    const message = createState.message;
    const el = formRef.current?.elements.namedItem(field);
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    const owner = Number(el.closest<HTMLElement>("[data-step]")?.dataset.step ?? LAST);
    setFieldErrors((prev) => ({ ...prev, [field]: { message, step: owner } }));
    setStep(owner);
    requestAnimationFrame(() => el.focus());
  }, [createState]);

  const stepErrors = (index: number) =>
    Object.entries(fieldErrors)
      .filter(([, v]) => v.step === index)
      .map(([name, v]) => [name, v.message] as const);

  const sectionClass = "grid gap-5 rounded-2xl border border-line bg-white p-4 shadow-xs sm:p-6";
  const groupClass = "grid min-w-0 gap-4 rounded-xl border border-line bg-bg-2/40 px-3 py-4 sm:px-4";
  const legendClass = "px-1 text-sm font-extrabold text-navy";
  const inputClass = "input mt-1 min-h-11 text-sm";
  const isLast = step === LAST;

  function stepHeader(index: number, intro: ReactNode) {
    const list = stepErrors(index);
    return (
      <header className="grid gap-3">
        <div>
          <p className="text-xs font-extrabold tracking-wide text-cobalt uppercase">
            Paso {index + 1} de {STEPS.length}
          </p>
          <h2 tabIndex={-1} className="mt-0.5 text-lg font-extrabold text-navy outline-none sm:text-xl">
            {STEPS[index]!.heading}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">{intro}</p>
        </div>
        {list.length > 0 && (
          <div role="alert" className="rounded-xl border border-red-solid/35 bg-red-l/50 px-4 py-3 text-sm text-navy">
            <p className="flex items-center gap-1.5 font-extrabold text-red-solid">
              <AlertCircle className="size-4" aria-hidden />
              {list.length === 1
                ? "Falta 1 dato por completar o corregir"
                : `Faltan ${list.length} datos por completar o corregir`}
            </p>
            <ul className="mt-1.5 grid gap-1 text-xs">
              {list.map(([name, message]) => (
                <li key={name}>
                  <button
                    type="button"
                    onClick={() => formRef.current?.querySelector<Control>(`[name="${name}"]`)?.focus()}
                    className="text-left font-semibold text-navy underline underline-offset-2 hover:text-cobalt"
                  >
                    {message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </header>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:items-start">
      <form
        ref={formRef}
        noValidate
        onKeyDown={onKeyDown}
        onChange={onFieldChange}
        onSubmit={onSubmit}
        className="grid scroll-mt-6 gap-5"
      >
        {/* Progreso */}
        <nav aria-label="Pasos de la solicitud" className="rounded-2xl border border-line bg-white p-4 shadow-xs">
          <p className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-xs font-extrabold tracking-wide text-muted uppercase">
              Etapa 1 de 4 · Solicitud en línea
            </span>
            <span className="text-sm font-extrabold text-navy sm:hidden">
              Paso {step + 1} de {STEPS.length}: {STEPS[step]!.title}
            </span>
          </p>
          <ol className="grid grid-cols-6 gap-1 sm:gap-1.5">
            {STEPS.map((s, i) => {
              const done = i !== step && i < reached;
              const current = i === step;
              const reachable = i <= reached || i === step + 1;
              return (
                <li key={s.title}>
                  <button
                    type="button"
                    onClick={() => goTo(i)}
                    disabled={!reachable}
                    aria-current={current ? "step" : undefined}
                    className="group grid w-full gap-2 rounded-xl p-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt disabled:cursor-not-allowed sm:p-1.5"
                  >
                    <span
                      className={`h-1.5 rounded-full transition-colors duration-300 ${
                        done || current ? "bg-cobalt" : "bg-line"
                      }`}
                    />
                    {/* Nombre por contenido (contiene el texto visible, WCAG 2.5.3); en celular solo se ve la barra. */}
                    <span className="sr-only sm:hidden">
                      Paso {i + 1}: {s.title}
                      {done ? " (completado)" : ""}
                    </span>
                    <span className="hidden items-center gap-2 sm:flex">
                      <span className="sr-only">Paso </span>
                      <span
                        className={`grid size-6 shrink-0 place-items-center rounded-lg text-xs font-black transition-colors ${
                          done ? "bg-green-solid text-white" : current ? "bg-cobalt text-yellow" : "bg-bg-2 text-muted"
                        }`}
                      >
                        {done ? (
                          <>
                            <Check className="size-3.5" aria-hidden />
                            <span className="sr-only">{i + 1}</span>
                          </>
                        ) : (
                          i + 1
                        )}
                      </span>
                      <span
                        className={`min-w-0 text-[0.7rem] leading-tight font-extrabold ${current ? "text-navy" : "text-muted"}`}
                      >
                        {s.title}
                      </span>
                      {done && <span className="sr-only"> (completado)</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="sr-only" aria-live="polite">
            Paso {step + 1} de {STEPS.length}: {STEPS[step]!.heading}
          </p>
        </nav>

        {/* Paso 1 · Grado */}
        <section data-step="0" hidden={step !== 0} className={sectionClass}>
          {stepHeader(0, "Elige si eres familia nueva o renovación, y el grado que cursará el estudiante el próximo año.")}

          <div className="grid gap-3 rounded-xl border border-cobalt/25 bg-cloud/60 p-4 text-sm text-ink-2">
            <p className="flex items-center gap-2 font-extrabold text-navy">
              <ClipboardList className="size-4 text-cobalt" aria-hidden /> Antes de empezar
            </p>
            <ul className="grid gap-1.5 text-xs leading-relaxed sm:grid-cols-2">
              <li className="flex gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-green-solid" aria-hidden />
                Ten a mano el Registro Civil o la Tarjeta de Identidad del estudiante y tu cédula.
              </li>
              <li className="flex gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-green-solid" aria-hidden />
                Te tomará unos 10 minutos. Los datos no se guardan hasta que radiques: no cierres la página.
              </li>
              <li className="flex gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-green-solid" aria-hidden />
                Solo adjuntas 2 documentos (identidad del estudiante y tu cédula), en PDF o foto. Los demás los subes
                después o los llevas en físico.
              </li>
              <li className="flex gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-green-solid" aria-hidden />
                Los campos con <span className="font-bold text-red-solid">*</span> son obligatorios.
              </li>
            </ul>
            <details className="group rounded-lg bg-white/80 px-3 py-2 text-xs">
              <summary className="cursor-pointer font-bold text-cobalt">
                Ver los {requiredDocs.length} documentos de la matrícula de {selectedGrade?.name ?? "este grado"}
              </summary>
              <ol className="mt-2 grid list-decimal gap-1 pl-5 text-ink-2">
                {requiredDocs.map((d) => (
                  <li key={d.key}>
                    <strong className="text-navy">{d.label}.</strong> {d.description}{" "}
                    <span className={d.essential ? "font-bold text-cobalt" : "text-muted"}>
                      {d.essential ? "(se adjunta en el formulario)" : "(después o en físico)"}
                    </span>
                  </li>
                ))}
              </ol>
            </details>
          </div>

          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="field-label mb-2">Tipo de solicitud</legend>
            {(
              [
                ["NEW", "Familia nueva", "El estudiante entra por primera vez al Liceo Lunita de Chía."],
                ["RENEWAL", "Renovación", "El estudiante ya estudia en el Liceo y continúa en 2027."],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-4 transition-all has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt ${
                  applicationType === value
                    ? "border-cobalt bg-cloud/70"
                    : "border-line bg-white hover:border-line-2 hover:bg-bg-2/40"
                }`}
              >
                <input
                  type="radio"
                  name="applicationType"
                  value={value}
                  checked={applicationType === value}
                  onChange={() => setApplicationType(value)}
                  className="mt-1"
                />
                <span>
                  <span className="block text-sm font-extrabold text-navy">{label}</span>
                  <span className="mt-0.5 block text-xs text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {applicationType === "RENEWAL" && (
            <RenewalPrefillPanel
              prefill={renewal}
              onPrefill={(next) => {
                setRenewal(next);
                if (next.suggestedNextGradeId) setSelectedGradeId(next.suggestedNextGradeId);
              }}
              onClear={() => setRenewal(null)}
            />
          )}

          <Field
            id={`${id}-grade`}
            label="Grado que cursará en 2027"
            required
            hint="Es el grado del próximo año, no el que cursa hoy. El valor de la matrícula aparece en la calculadora."
            error={errors.targetGradeId}
          >
            {(a) => (
              <select
                {...a}
                name="targetGradeId"
                required
                value={selectedGradeId}
                onChange={(e) => setSelectedGradeId(e.target.value)}
                className="input mt-1 min-h-11 text-sm font-bold"
              >
                {gradesByLevel.map(([level, list]) => (
                  <optgroup key={level} label={level}>
                    {list.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
          </Field>
        </section>

        {/* Paso 2 · Estudiante */}
        <section
          key={`stu-${renewal?.studentDocNumber ?? ""}-${applicationType}`}
          data-step="1"
          hidden={step !== 1}
          className={sectionClass}
        >
          {stepHeader(1, "Escribe los datos tal como aparecen en el Registro Civil o la Tarjeta de Identidad del estudiante.")}

          <fieldset className={groupClass}>
            <legend className={legendClass}>Identificación</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${id}-sf`} label="Nombres" required error={errors.studentFirstName}>
                {(a) => (
                  <input
                    {...a}
                    name="studentFirstName"
                    required
                    minLength={2}
                    autoComplete="off"
                    placeholder="Ej. Samuel Alejandro"
                    className={inputClass}
                  />
                )}
              </Field>
              <Field id={`${id}-sl`} label="Apellidos" required error={errors.studentLastName}>
                {(a) => (
                  <input
                    {...a}
                    name="studentLastName"
                    required
                    minLength={2}
                    autoComplete="off"
                    placeholder="Ej. Torres Méndez"
                    className={inputClass}
                  />
                )}
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id={`${id}-sdt`} label="Tipo de documento" required>
                {(a) => (
                  <select
                    {...a}
                    name="studentDocType"
                    defaultValue={prefill(renewal?.studentDocType, "TI")}
                    className={inputClass}
                  >
                    {DOCUMENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {DOCUMENT_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field
                id={`${id}-sdn`}
                label="Número de documento"
                required
                hint="Solo números, sin puntos ni espacios."
                error={errors.studentDocNumber}
              >
                {(a) => (
                  <input
                    {...a}
                    name="studentDocNumber"
                    required
                    minLength={5}
                    inputMode="numeric"
                    defaultValue={prefill(renewal?.studentDocNumber)}
                    placeholder="Ej. 1072345678"
                    className={`${inputClass} tabular`}
                  />
                )}
              </Field>
              <Field id={`${id}-sbd`} label="Fecha de nacimiento" required error={errors.studentBirthDate}>
                {(a) => (
                  <input
                    {...a}
                    name="studentBirthDate"
                    type="date"
                    required
                    min="1990-01-01"
                    max={today}
                    className={inputClass}
                  />
                )}
              </Field>
            </div>
          </fieldset>

          <fieldset className={groupClass}>
            <legend className={legendClass}>
              Datos para el SIMAT{" "}
              <span className="font-normal text-muted">(registro oficial del Ministerio de Educación)</span>
            </legend>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id={`${id}-sex`} label="Sexo" required error={errors.studentSex}>
                {(a) => (
                  <select {...a} name="studentSex" required defaultValue="" className={inputClass}>
                    <option value="" disabled>
                      Selecciona…
                    </option>
                    {STUDENT_SEXES.map((v) => (
                      <option key={v} value={v}>
                        {SEX_LABELS[v]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id={`${id}-bc`} label="País de nacimiento" required error={errors.birthCountry}>
                {(a) => <input {...a} name="birthCountry" required defaultValue="Colombia" className={inputClass} />}
              </Field>
              <PlaceSelect
                idBase={`${id}-birth`}
                departmentName="birthDepartment"
                municipalityName="birthMunicipality"
                departmentLabel="Departamento de nacimiento"
                municipalityLabel="Municipio de nacimiento"
                error={errors.birthMunicipality ?? errors.birthDepartment}
                inputClass={inputClass}
              />
              <PlaceSelect
                idBase={`${id}-res`}
                municipalityName="residenceMunicipality"
                departmentLabel="Departamento donde vive"
                municipalityLabel="Municipio donde vive"
                defaultMunicipality="25175"
                required
                error={errors.residenceMunicipality}
                inputClass={inputClass}
              />
              <Field
                id={`${id}-zone`}
                label="Zona"
                required
                hint="Rural si vive en vereda."
                error={errors.residenceZone}
              >
                {(a) => (
                  <select {...a} name="residenceZone" required defaultValue="" className={inputClass}>
                    <option value="" disabled>
                      Selecciona…
                    </option>
                    {RESIDENCE_ZONES.map((v) => (
                      <option key={v} value={v}>
                        {ZONE_LABELS[v]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field
                id={`${id}-str`}
                label="Estrato"
                required
                hint="Aparece en el recibo de luz o de agua."
                error={errors.socioeconomicStratum}
              >
                {(a) => (
                  <select {...a} name="socioeconomicStratum" required defaultValue="" className={inputClass}>
                    <option value="" disabled>
                      Selecciona…
                    </option>
                    {[1, 2, 3, 4, 5, 6].map((v) => (
                      <option key={v} value={v}>
                        Estrato {v}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field
                id={`${id}-sis`}
                label="Sisbén IV"
                required
                className="sm:col-span-2"
                hint="Si no tienen encuesta del Sisbén, elige «No tiene encuesta Sisbén»."
                error={errors.sisbenGroup}
              >
                {(a) => (
                  <select {...a} name="sisbenGroup" required defaultValue="" className={inputClass}>
                    <option value="" disabled>
                      Selecciona…
                    </option>
                    {SISBEN_GROUPS.map((v) => (
                      <option key={v} value={v}>
                        {SISBEN_LABELS[v]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
          </fieldset>

          <fieldset className={groupClass}>
            <legend className={legendClass}>Salud y colegio anterior</legend>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id={`${id}-eps`} label="EPS" error={errors.studentEps}>
                {(a) => <input {...a} name="studentEps" placeholder="Ej. Sanitas, Sura, Compensar" className={inputClass} />}
              </Field>
              <Field id={`${id}-rh`} label="Grupo sanguíneo y RH" error={errors.studentBloodType}>
                {(a) => <input {...a} name="studentBloodType" placeholder="Ej. O+" className={inputClass} />}
              </Field>
              <Field
                id={`${id}-prev`}
                label="Colegio anterior"
                hint="Déjalo vacío si es su primer colegio."
                error={errors.previousSchool}
              >
                {(a) => <input {...a} name="previousSchool" className={inputClass} />}
              </Field>
            </div>
          </fieldset>

          <fieldset className={`${groupClass} border-dashed bg-white`}>
            <legend className={legendClass}>Caracterización (datos sensibles)</legend>
            <p className="-mt-1 flex gap-2 text-xs leading-relaxed text-muted">
              <Info className="mt-0.5 size-3.5 shrink-0 text-cobalt" aria-hidden />
              <span>
                El SIMAT los pide para programas de inclusión (Ley 1581, art. 6). Responder es voluntario: puedes elegir
                «Prefiero no informar». Solo Secretaría los ve.
              </span>
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id={`${id}-eth`} label="Grupo étnico" required error={errors.ethnicGroup}>
                {(a) => (
                  <select {...a} name="ethnicGroup" required defaultValue="" className={inputClass}>
                    <option value="" disabled>
                      Selecciona…
                    </option>
                    {ETHNIC_GROUPS.map((v) => (
                      <option key={v} value={v}>
                        {ETHNIC_LABELS[v]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id={`${id}-dis`} label="Discapacidad" required error={errors.disabilityType}>
                {(a) => (
                  <select {...a} name="disabilityType" required defaultValue="" className={inputClass}>
                    <option value="" disabled>
                      Selecciona…
                    </option>
                    {DISABILITY_TYPES.map((v) => (
                      <option key={v} value={v}>
                        {DISABILITY_LABELS[v]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id={`${id}-vic`} label="Víctima del conflicto" required error={errors.conflictVictim}>
                {(a) => (
                  <select {...a} name="conflictVictim" required defaultValue="" className={inputClass}>
                    <option value="" disabled>
                      Selecciona…
                    </option>
                    {VICTIM_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {VICTIM_LABELS[v]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
          </fieldset>
        </section>

        {/* Paso 3 · Acudiente */}
        <section
          key={`gua-${renewal?.studentDocNumber ?? ""}-${applicationType}`}
          data-step="2"
          hidden={step !== 2}
          className={sectionClass}
        >
          {stepHeader(2, (
              <>
                Escribe los datos de la persona responsable del estudiante y de los pagos.{" "}
                <strong className="text-navy">Tu número de documento será tu llave</strong> para consultar la solicitud,
                subir documentos y pagar.
              </>
          ))}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-gf`} label="Nombres" required error={errors.guardianFirstName}>
              {(a) => (
                <input
                  {...a}
                  name="guardianFirstName"
                  required
                  minLength={2}
                  autoComplete="given-name"
                  className={inputClass}
                />
              )}
            </Field>
            <Field id={`${id}-gl`} label="Apellidos" required error={errors.guardianLastName}>
              {(a) => (
                <input
                  {...a}
                  name="guardianLastName"
                  required
                  minLength={2}
                  autoComplete="family-name"
                  className={inputClass}
                />
              )}
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-gdt`} label="Tipo de documento" required>
              {(a) => (
                <select
                  {...a}
                  name="guardianDocType"
                  defaultValue={prefill(renewal?.guardianDocType, "CC")}
                  className={inputClass}
                >
                  {DOCUMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {DOCUMENT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              id={`${id}-gdn`}
              label="Número de documento"
              required
              hint="Solo números, sin puntos. Guárdalo: lo pediremos junto con el código de radicado."
              error={errors.guardianDocNumber}
            >
              {(a) => (
                <input
                  {...a}
                  name="guardianDocNumber"
                  required
                  minLength={5}
                  inputMode="numeric"
                  defaultValue={prefill(renewal?.guardianDocNumber)}
                  placeholder="Ej. 52123456"
                  className={`${inputClass} tabular`}
                />
              )}
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id={`${id}-gph`}
              label="Celular / WhatsApp"
              required
              hint="Secretaría te escribirá aquí si falta algo."
              error={errors.guardianPhone}
            >
              {(a) => (
                <input
                  {...a}
                  name="guardianPhone"
                  type="tel"
                  required
                  minLength={7}
                  autoComplete="tel"
                  placeholder="Ej. 300 123 4567"
                  className={`${inputClass} tabular`}
                />
              )}
            </Field>
            <Field
              id={`${id}-gem`}
              label="Correo electrónico"
              required
              hint="Recibirás aquí las novedades del proceso."
              error={errors.guardianEmail}
            >
              {(a) => (
                <input
                  {...a}
                  name="guardianEmail"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="familia@correo.com"
                  className={inputClass}
                />
              )}
            </Field>
          </div>

          <Field id={`${id}-addr`} label="Dirección de residencia" error={errors.address}>
            {(a) => (
              <input
                {...a}
                name="address"
                autoComplete="street-address"
                placeholder="Barrio o vereda y dirección"
                className={inputClass}
              />
            )}
          </Field>
        </section>

        {/* Paso 4 · Documentos (solo identidad obligatoria) */}
        <section data-step="3" hidden={step !== 3} className={sectionClass}>
          {stepHeader(3, (
            <>
              Hoy solo necesitamos los <strong className="text-navy">documentos de identidad</strong>. Los demás no
              bloquean tu solicitud: súbelos después con tu código de radicado o llévalos en físico a Secretaría.
            </>
          ))}

          <fieldset className={groupClass}>
            <legend className={legendClass}>Adjunta ahora</legend>
            <p className="-mt-1 text-xs leading-relaxed text-muted">
              PDF o foto (JPG, PNG o WebP), máximo 5 MB cada uno. Desde el celular puedes tomar la foto en este momento.
              Se guardan en una bóveda privada que solo ve Secretaría.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {essentialDocs.map((d) => (
                <Field
                  key={d.key}
                  id={`${id}-doc-${d.key}`}
                  label={d.label}
                  required
                  hint={fileNames[d.key] ? `Archivo elegido: ${fileNames[d.key]}` : d.description}
                  error={errors[`doc_${d.key}`]}
                >
                  {(a) => (
                    <input
                      {...a}
                      name={`doc_${d.key}`}
                      type="file"
                      required
                      accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
                      onChange={(e) => onFilePicked(d.key, e.currentTarget)}
                      className="mt-1 block w-full min-w-0 rounded-control border-2 border-dashed border-line-2 bg-white p-2 text-sm text-ink-2 file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-control file:border-0 file:bg-cobalt file:px-4 file:py-2 file:text-sm file:font-bold file:text-white aria-[invalid=true]:border-red-solid"
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>

          {laterDocs.length > 0 && (
            <fieldset className={groupClass}>
              <legend className={legendClass}>¿Cómo entregarás los demás?</legend>
              <p className="-mt-1 text-xs leading-relaxed text-muted">
                Elige para cada uno. Puedes cambiarlo después desde «Continuar mi proceso».
              </p>
              <ul className="grid gap-2">
                {laterDocs.map((d) => (
                  <li key={d.key} className="grid gap-2 rounded-xl border border-line bg-white p-3 sm:grid-cols-[1fr_auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-navy">{d.label}</p>
                      <p className="text-xs text-muted">{d.description}</p>
                    </div>
                    <div role="radiogroup" aria-label={`Entrega de ${d.label}`} className="flex flex-wrap gap-1.5">
                      {(["ONLINE", "PHYSICAL"] as const).map((value) => (
                        <label
                          key={value}
                          className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-control border px-3 py-1.5 text-xs font-bold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt ${
                            (deliveries[d.key] ?? "ONLINE") === value
                              ? "border-cobalt bg-cloud text-navy"
                              : "border-line-2 bg-white text-muted hover:bg-bg-2"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`delivery_${d.key}`}
                            value={value}
                            checked={(deliveries[d.key] ?? "ONLINE") === value}
                            onChange={() => setDeliveries((prev) => ({ ...prev, [d.key]: value }))}
                          />
                          {ADMISSION_DOC_DELIVERY_LABELS[value]}
                        </label>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
        </section>

        {/* Paso 5 · Beneficios */}
        <section data-step="4" hidden={step !== 4} className={sectionClass}>
          {stepHeader(4, "Los descuentos no se marcan a mano: el pronto pago depende de la fecha y el de hermanos lo verificamos con las matrículas actuales.")}

          <div className="grid gap-3 sm:grid-cols-2">
            {/* Pronto pago: automático por fecha */}
            <div
              className={`rounded-xl border p-4 ${
                earlyBirdOpen ? "border-green-solid/40 bg-green-l/45" : "border-line bg-bg-2/50"
              }`}
            >
              <p className="inline-flex items-center gap-2 text-sm font-extrabold text-navy">
                <CalendarClock className="size-4 text-cobalt" aria-hidden /> Pronto pago · −10% matrícula
              </p>
              {earlyBirdOpen ? (
                <>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
                    No tienes que hacer nada: se aplica <strong>automáticamente</strong> y queda confirmado si pagas
                    la matrícula a más tardar el <strong>{DEADLINE_LABEL}</strong>.
                  </p>
                  <p className="mt-2 inline-flex rounded-pill bg-white px-2.5 py-1 text-xs font-extrabold text-green-solid">
                    {daysLeft === 0 ? "Hoy es el último día" : `Quedan ${daysLeft} ${daysLeft === 1 ? "día" : "días"}`}
                  </p>
                </>
              ) : (
                <p className="mt-1.5 text-xs leading-relaxed text-muted">
                  La fecha de pronto pago ({DEADLINE_LABEL}) ya pasó. La matrícula se liquida con el valor pleno.
                </p>
              )}
            </div>

            {/* Hermanos: se declara y el servidor lo verifica */}
            <div className={`rounded-xl border p-4 ${claimsSibling ? "border-cobalt/40 bg-cloud/60" : "border-line bg-white"}`}>
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  name="claimsSibling"
                  checked={claimsSibling}
                  onChange={(e) => setClaimsSibling(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <span className="inline-flex items-center gap-2 text-sm font-extrabold text-navy">
                    <Users className="size-4 text-cobalt" aria-hidden /> Hermanos en el Liceo · −8% pensión
                  </span>
                  <span className="mt-1 block text-xs text-muted">
                    Márcalo solo si otro hijo(a) estudia hoy en el Liceo.
                  </span>
                </span>
              </label>
              {claimsSibling && (
                <Field
                  id={`${id}-sib`}
                  label="Documento del hermano(a) que estudia en el Liceo"
                  required
                  className="mt-3"
                  hint="Lo comparamos con las matrículas activas y el acudiente registrado. Si no coincide, Secretaría lo revisa y te avisa."
                  error={errors.siblingDocNumber}
                >
                  {(a) => (
                    <input
                      {...a}
                      name="siblingDocNumber"
                      required
                      minLength={5}
                      inputMode="numeric"
                      placeholder="Solo números"
                      className={`${inputClass} bg-white tabular`}
                    />
                  )}
                </Field>
              )}
            </div>
          </div>

          <p className="flex gap-2 rounded-xl bg-bg-2/60 px-4 py-3 text-xs leading-relaxed text-ink-2">
            <Info className="mt-0.5 size-3.5 shrink-0 text-cobalt" aria-hidden />
            ¿No aplica ninguno? No pasa nada: pulsa «Siguiente» para revisar tu solicitud.
          </p>
        </section>

        {/* Paso 6 · Revisar y radicar */}
        <section data-step="5" hidden={step !== 5} className={sectionClass}>
          {stepHeader(5, "Confirma que todo esté bien. Si algo no está correcto, pulsa «Corregir» y vuelve a este paso.")}

          {summary && (
            <div className="grid gap-3 xl:grid-cols-2">
              {(
                [
                  ["Grado", "grade", 0],
                  ["Estudiante", "student", 1],
                  ["Acudiente", "guardian", 2],
                  ["Documentos", "documents", 3],
                  ["Beneficios", "benefits", 4],
                ] as const
              ).map(([title, key, target]) => (
                <section
                  key={key}
                  aria-label={title}
                  className="rounded-xl border border-line bg-bg-2/40 p-4 text-sm"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                    <h3 className="text-sm font-extrabold text-navy">{title}</h3>
                    <button
                      type="button"
                      onClick={() => goTo(target)}
                      className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-xs font-bold text-cobalt hover:bg-cloud focus-visible:outline-2 focus-visible:outline-cobalt"
                    >
                      <Pencil className="size-3" aria-hidden /> Corregir
                      <span className="sr-only"> {title.toLowerCase()}</span>
                    </button>
                  </div>
                  <dl className="mt-2 grid gap-1.5">
                    {summary[key].map((row) => (
                      <div key={row.label} className="grid grid-cols-[8.5rem_1fr] gap-2 text-xs">
                        <dt className="text-muted">{row.label}</dt>
                        <dd
                          className={`min-w-0 font-bold break-words ${
                            row.value === "Sin informar" ? "font-semibold text-muted italic" : "text-navy"
                          }`}
                        >
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-cloud/80 px-4 py-3">
            <p className="text-sm font-bold text-navy">Matrícula a pagar en la etapa 3</p>
            <p className="text-lg font-black text-cobalt tabular">{formatCop(fees.enrollmentFinal)}</p>
          </div>

          <div className="rounded-xl border border-line p-4 text-xs leading-relaxed text-ink-2">
            <p className="font-extrabold text-navy">Al radicar:</p>
            <ol className="mt-1 grid list-decimal gap-0.5 pl-5">
              <li>Verás tu <strong>código de radicado</strong> (empieza por ADM-2027). Guárdalo.</li>
              <li>Con ese código y tu documento subes los documentos que falten y reportas el pago.</li>
              <li>Secretaría revisa todo y te confirma el cupo.</li>
            </ol>
          </div>

          <div>
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-xs leading-relaxed text-ink-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt ${
                errors.habeasDataAccepted ? "border-red-solid bg-red-l/30" : "border-cobalt/25 bg-cloud/65"
              }`}
            >
              <input
                type="checkbox"
                name="habeasDataAccepted"
                required
                data-label="Autorización de datos"
                aria-invalid={errors.habeasDataAccepted ? true : undefined}
                aria-describedby={errors.habeasDataAccepted ? `${id}-hd-err` : undefined}
                className="mt-0.5 shrink-0"
              />
              <span>
                <strong className="text-navy">Autorización Ley 1581 de 2012 (datos de menores):</strong> autorizo al
                Liceo Lunita de Chía a tratar los datos y documentos aquí registrados solo con fines educativos y de
                matrícula.
              </span>
            </label>
            {errors.habeasDataAccepted && (
              <p id={`${id}-hd-err`} className="mt-1 flex items-start gap-1 text-xs font-bold text-red-solid">
                <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
                {errors.habeasDataAccepted}
              </p>
            )}
          </div>

          {createState.status === "error" && createState.message && !createState.field && (
            <p role="alert" className="rounded-xl border border-red-solid/35 bg-red-l/50 px-4 py-3 text-sm font-semibold text-red-solid">
              {createState.message}
            </p>
          )}
        </section>

        {/* Navegación del asistente */}
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => goTo(step - 1)}
            disabled={step === 0}
            className={`${pillButtonClass({ variant: "outline" })} disabled:invisible`}
          >
            <ArrowLeft aria-hidden /> Atrás
          </button>
          <span className="hidden text-xs font-semibold text-muted tabular sm:inline">
            Paso {step + 1} de {STEPS.length}
          </span>
          {isLast ? (
            <button type="submit" disabled={creating} className={pillButtonClass({ variant: "navy" })}>
              {creating ? "Radicando…" : "Radicar solicitud"}
              <Check aria-hidden />
            </button>
          ) : (
            <button type="button" onClick={() => goTo(step + 1)} className={pillButtonClass({ variant: "navy" })}>
              <span className="sm:hidden">Siguiente</span>
              <span className="hidden sm:inline">Siguiente: {STEPS[step + 1]!.title}</span>
              <ArrowRight aria-hidden />
            </button>
          )}
        </div>
      </form>

      {/* Calculadora transparente lateral */}
      <aside
        aria-label="Calculadora de valores 2027"
        className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm lg:sticky lg:top-6"
      >
        <div
          className="px-5 py-5 text-white"
          style={{ background: "linear-gradient(130deg, #0F1747 0%, #242A82 60%, #303296 100%)" }}
        >
          <div className="flex items-center gap-2 text-xs font-extrabold tracking-wider text-yellow uppercase">
            <Calculator className="size-4" aria-hidden /> Calculadora 2027
          </div>
          <p className="mt-2 text-lg font-black text-white">
            {selectedGrade?.name} · {selectedGrade?.levelName}
          </p>
          <p className="mt-0.5 text-xs text-white/80">Valores estimados, sin cobros ocultos.</p>
        </div>

        <dl className="grid gap-2.5 p-5 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Matrícula</dt>
            <dd className="font-semibold text-navy tabular">{formatCop(fees.enrollmentBase)}</dd>
          </div>
          {fees.enrollmentDiscount > 0 && (
            <div className="flex justify-between gap-2 text-green-solid">
              <dt className="inline-flex items-start gap-1">
                <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  Pronto pago
                  <span className="block text-[0.68rem] font-semibold">si pagas hasta el {DEADLINE_LABEL}</span>
                </span>
              </dt>
              <dd className="font-bold tabular">−{formatCop(fees.enrollmentDiscount)}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between rounded-xl bg-cloud/80 px-3.5 py-2.5">
            <dt className="text-xs font-extrabold text-navy uppercase">Total matrícula</dt>
            <dd className="text-xl font-black text-cobalt tabular">{formatCop(fees.enrollmentFinal)}</dd>
          </div>

          <div className="mt-2 flex justify-between">
            <dt className="text-muted">Pensión mensual (feb–nov)</dt>
            <dd className="font-semibold text-navy tabular">{formatCop(fees.monthlyBase)}</dd>
          </div>
          {fees.monthlyDiscount > 0 && (
            <div className="flex justify-between gap-2 text-orange-solid">
              <dt className="inline-flex items-start gap-1">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>
                  Hermanos (−8%)
                  <span className="block text-[0.68rem] font-semibold">por verificar</span>
                </span>
              </dt>
              <dd className="font-bold tabular">−{formatCop(fees.monthlyDiscount)}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between border-t border-line pt-2.5">
            <dt className="text-sm font-extrabold text-navy">Pensión neta</dt>
            <dd className="text-lg font-black text-navy tabular">{formatCop(fees.monthlyFinal)}</dd>
          </div>
        </dl>

        <div className="grid gap-3 border-t border-line p-5 pt-4 text-xs text-muted">
          <p className="inline-flex items-start gap-1.5 leading-relaxed">
            <CreditCard className="mt-0.5 size-3.5 shrink-0 text-cobalt" aria-hidden />
            La matrícula se paga en la etapa 3: PSE, Nequi, Bre-B o transferencia.
          </p>
          <p className="inline-flex items-start gap-1.5 leading-relaxed">
            <Lock className="mt-0.5 size-3.5 shrink-0 text-cobalt" aria-hidden />
            Documentos en bóveda privada con acceso exclusivo de Secretaría.
          </p>
        </div>
      </aside>
    </div>
  );
}

"use client";

import { Link2, Save, ShieldCheck, Shuffle, Timer } from "lucide-react";
import { startTransition, useActionState, useEffect, useId, useState } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import type { AulaActionState } from "@/modules/aula/actions";
import { updateQuizSettingsAction } from "@/modules/aula/quizzes/actions";
import { GRADE_POLICY_LABELS, type GradePolicy } from "@/modules/aula/quizzes/engine";
import type { TeacherQuizData } from "@/modules/aula/quizzes/queries";
import { DIMENSION_LABELS, type SieeDimension } from "@/modules/siga/siee-grades/calculator";

const INITIAL: AulaActionState = { status: "idle" };
const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Fecha → valor de `<input type="datetime-local">` en hora de Colombia. */
function toBogotaInput(value: Date | string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - BOGOTA_OFFSET_MS).toISOString().slice(0, 16);
}

const REVIEW_OPTIONS = [
  { value: "IMMEDIATE", label: "Nota y respuestas al terminar", hint: "Ideal para quices de práctica." },
  { value: "AFTER_CLOSE", label: "Nota al terminar, respuestas tras el cierre", hint: "Evita que se pasen las respuestas." },
  { value: "SCORE_ONLY", label: "Solo la nota", hint: "Nunca muestra la clave." },
] as const;

const POLICY_HINTS: Record<GradePolicy, string> = {
  BEST: "Premia el esfuerzo: cuenta el intento con mejor nota.",
  LAST: "Cuenta el último intento enviado, aunque sea menor.",
  AVERAGE: "Promedia todos los intentos terminados.",
};

function Toggle({ name, label, hint, defaultChecked }: { name: string; label: string; hint: string; defaultChecked: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-control border border-line bg-white px-3 py-2.5 hover:bg-cloud/50">
      <input id={id} type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 size-4 shrink-0 accent-cobalt" />
      <span className="min-w-0">
        <span className="block text-sm font-bold text-navy">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

/** Configuración completa del examen, incluido el tipo de nota que sube solo a SIGA. */
export function QuizSettingsForm({ courseAssignmentId, data }: { courseAssignmentId: string; data: TeacherQuizData }) {
  const { quiz, availableDimensions, questions } = data;
  const [state, action, pending] = useActionState(updateQuizSettingsAction, INITIAL);
  const [syncToSiga, setSyncToSiga] = useState(quiz.syncToSiga);
  const [dimension, setDimension] = useState<SieeDimension>(
    (quiz.sigaDimension as SieeDimension | null) ?? availableDimensions[0]?.dimension ?? "SABER",
  );
  const [weight, setWeight] = useState(quiz.sigaWeight ? String(quiz.sigaWeight) : "");
  const [policy, setPolicy] = useState<GradePolicy>(quiz.settings.gradePolicy);
  const [maxAttempts, setMaxAttempts] = useState(String(quiz.maxAttempts));
  const fid = useId();

  useEffect(() => {
    if (state.status === "success") emitToast({ title: "Configuración guardada", description: state.message, tone: "success" });
    else if (state.status === "error" && state.message) emitToast({ title: "Revisa la configuración", description: state.message, tone: "error" });
  }, [state]);

  const available = availableDimensions.find((d) => d.dimension === dimension)?.availableWeight ?? 100;
  const weightNum = Number(weight.replace(",", "."));
  const overWeight = syncToSiga && Number.isFinite(weightNum) && weightNum > available;
  const hasEssay = questions.some((q) => q.type === "ESSAY");

  return (
    <form
      // onSubmit en vez de `action`: React no reinicia el formulario y los campos muestran lo guardado.
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
      className="grid gap-5"
    >
      <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
      <input type="hidden" name="activityId" value={quiz.id} />

      {/* ---------------- Tipo de nota (lo más importante para el docente) ---------------- */}
      <fieldset className="card grid gap-4 border-2 border-sky-solid/30 bg-white">
        <legend className="sr-only">Tipo de nota</legend>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-control bg-sky-l text-sky-solid">
              <Link2 className="size-5" aria-hidden />
            </span>
            <div>
              <h3 className="text-base font-black text-navy">Tipo de nota</h3>
              <p className="text-sm text-muted">
                Al terminar el examen la nota (1,0 – 5,0) se sube sola a la planilla de SIGA, sin digitar nada.
              </p>
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-pill border border-line-2 bg-cloud px-3 py-1.5 text-sm font-bold text-navy">
            <input
              type="checkbox"
              name="syncToSiga"
              checked={syncToSiga}
              onChange={(e) => setSyncToSiga(e.target.checked)}
              className="size-4 accent-cobalt"
            />
            Subir nota a SIGA
          </label>
        </div>

        {syncToSiga ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <label htmlFor={`${fid}-dim`} className="text-xs font-bold text-navy">
                Dimensión SIEE
              </label>
              <select
                id={`${fid}-dim`}
                name="sieeDimension"
                value={dimension}
                onChange={(e) => setDimension(e.target.value as SieeDimension)}
                className="input min-h-11"
              >
                {availableDimensions.map((d) => (
                  <option key={d.dimension} value={d.dimension}>
                    {DIMENSION_LABELS[d.dimension]} (disponible: {d.availableWeight}%)
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={`${fid}-w`} className="text-xs font-bold text-navy">
                Porcentaje dentro de la dimensión
              </label>
              <div className="relative">
                <input
                  id={`${fid}-w`}
                  name="weightPercent"
                  inputMode="decimal"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  placeholder={`Máx. ${available}`}
                  aria-invalid={overWeight || undefined}
                  aria-describedby={`${fid}-w-hint`}
                  className="input min-h-11 pr-8 tabular-nums"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm font-bold text-muted">%</span>
              </div>
              <p id={`${fid}-w-hint`} className={`text-xs ${overWeight ? "font-bold text-red-solid" : "text-muted"}`}>
                {overWeight ? `Solo queda ${available}% en ${DIMENSION_LABELS[dimension]}.` : `Queda ${available}% libre en esta dimensión.`}
              </p>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={`${fid}-pol`} className="text-xs font-bold text-navy">
                Intento que cuenta
              </label>
              <select
                id={`${fid}-pol`}
                name="gradePolicy"
                value={policy}
                onChange={(e) => setPolicy(e.target.value as GradePolicy)}
                className="input min-h-11"
              >
                {(Object.keys(GRADE_POLICY_LABELS) as GradePolicy[]).map((p) => (
                  <option key={p} value={p}>
                    {GRADE_POLICY_LABELS[p]}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted">{Number(maxAttempts) > 1 ? POLICY_HINTS[policy] : "Con un solo intento cuenta ese."}</p>
            </div>
            <p className="rounded-control bg-cloud/70 px-3 py-2 text-xs text-navy sm:col-span-3">
              {hasEssay
                ? "Este examen tiene preguntas abiertas: la nota sube a SIGA cuando termines de calificarlas en «Por calificar»."
                : "Todas las preguntas se califican solas: la nota sube a SIGA en el momento en que el estudiante envía."}{" "}
              Si cambias el tipo de nota o el porcentaje, las notas ya subidas se mueven a la nueva columna.
            </p>
          </div>
        ) : (
          <>
            <div className="grid max-w-xs gap-1.5">
              <label htmlFor={`${fid}-pol2`} className="text-xs font-bold text-navy">
                Intento que cuenta
              </label>
              <select
                id={`${fid}-pol2`}
                name="gradePolicy"
                value={policy}
                onChange={(e) => setPolicy(e.target.value as GradePolicy)}
                className="input min-h-11"
              >
                {(Object.keys(GRADE_POLICY_LABELS) as GradePolicy[]).map((p) => (
                  <option key={p} value={p}>
                    {GRADE_POLICY_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <p className="rounded-control bg-cloud/70 px-3 py-2 text-xs text-navy">
              La nota queda solo en Órbita Virtual.
              {quiz.sigaLabel ? " Las notas que ya estaban en SIGA se conservan; puedes volver a activarlo cuando quieras." : ""}
            </p>
          </>
        )}
      </fieldset>

      {/* ---------------- Datos y ventana ---------------- */}
      <fieldset className="card grid gap-4 bg-white">
        <legend className="sr-only">Datos generales</legend>
        <h3 className="flex items-center gap-2 text-base font-black text-navy">
          <Timer className="size-4 text-cobalt" aria-hidden /> Datos, ventana y tiempo
        </h3>
        <div className="grid gap-1.5">
          <label htmlFor={`${fid}-t`} className="text-xs font-bold text-navy">
            Título
          </label>
          <input id={`${fid}-t`} name="title" required minLength={3} maxLength={120} defaultValue={quiz.title} className="input min-h-11" />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${fid}-i`} className="text-xs font-bold text-navy">
            Instrucciones para el estudiante
          </label>
          <textarea
            id={`${fid}-i`}
            name="instructions"
            rows={3}
            maxLength={2000}
            defaultValue={quiz.instructions}
            className="input resize-y py-2"
            placeholder="Ej. Lee con calma. Puedes usar calculadora."
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-o`} className="text-xs font-bold text-navy">
              Abre (opcional)
            </label>
            <input id={`${fid}-o`} type="datetime-local" name="opensAt" defaultValue={toBogotaInput(quiz.opensAt)} className="input min-h-11" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-c`} className="text-xs font-bold text-navy">
              Cierra (opcional)
            </label>
            <input id={`${fid}-c`} type="datetime-local" name="closesAt" defaultValue={toBogotaInput(quiz.dueDate)} className="input min-h-11" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-tl`} className="text-xs font-bold text-navy">
              Tiempo límite (min, 0 = sin límite)
            </label>
            <input
              id={`${fid}-tl`}
              type="number"
              name="timeLimitMinutes"
              min={0}
              max={240}
              defaultValue={quiz.timeLimitMinutes ?? 0}
              className="input min-h-11 tabular-nums"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-a`} className="text-xs font-bold text-navy">
              Intentos permitidos
            </label>
            <input
              id={`${fid}-a`}
              type="number"
              name="maxAttempts"
              min={1}
              max={5}
              value={maxAttempts}
              onChange={(e) => setMaxAttempts(e.target.value)}
              className="input min-h-11 tabular-nums"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-d`} className="text-xs font-bold text-navy">
              Preguntas por intento (0 = todas)
            </label>
            <input
              id={`${fid}-d`}
              type="number"
              name="drawCount"
              min={0}
              max={200}
              defaultValue={quiz.settings.drawCount ?? 0}
              className="input min-h-11 tabular-nums"
            />
          </div>
        </div>
        <p className="text-xs text-muted">
          Los ajustes PIAR (tiempo extra e intentos adicionales) se suman a estos valores solo para el estudiante que los tenga.
        </p>
      </fieldset>

      {/* ---------------- Integridad y revisión ---------------- */}
      <fieldset className="card grid gap-4 bg-white">
        <legend className="sr-only">Integridad y revisión</legend>
        <h3 className="flex items-center gap-2 text-base font-black text-navy">
          <Shuffle className="size-4 text-cobalt" aria-hidden /> Versiones, integridad y revisión
        </h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle
            name="shuffleQuestions"
            label="Barajar el orden de las preguntas"
            hint="Cada estudiante recibe un orden distinto."
            defaultChecked={quiz.settings.shuffleQuestions}
          />
          <Toggle
            name="shuffleOptions"
            label="Barajar las opciones"
            hint="Cambia el orden de A, B, C… en cada intento."
            defaultChecked={quiz.settings.shuffleOptions}
          />
          <Toggle
            name="examMode"
            label="Modo examen"
            hint="Permite fijar un máximo de salidas: al superarlo el examen se envía solo."
            defaultChecked={quiz.settings.examMode}
          />
          <Toggle
            name="lockNavigation"
            label="Sin regresar a preguntas anteriores"
            hint="Una pregunta a la vez: evita volver a cambiar respuestas ya vistas."
            defaultChecked={quiz.settings.lockNavigation}
          />
        </div>
        <label className="grid max-w-md gap-1">
          <span className="text-xs font-bold text-navy">Salidas permitidas en modo examen</span>
          <select name="maxFocusLosses" defaultValue={String(quiz.settings.maxFocusLosses ?? 0)} className="input min-h-10">
            <option value="0">Sin límite (solo se registran)</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "1 salida: a la primera se envía" : `${n} salidas y se envía solo`}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted">
            Siempre: pantalla completa, copiar/pegar bloqueado, marca de agua con el nombre del estudiante y registro de salidas.
          </span>
        </label>
        <label className="grid max-w-md gap-1">
          <span className="text-xs font-bold text-navy">Tiempo por pregunta (anti fotos e IA)</span>
          <select name="secondsPerQuestion" defaultValue={String(quiz.settings.secondsPerQuestion ?? 0)} className="input min-h-10">
            <option value="0">Sin límite por pregunta</option>
            {[20, 30, 45, 60, 90, 120, 180, 300].map((n) => (
              <option key={n} value={n}>
                {n < 60 ? `${n} segundos` : `${n / 60} ${n === 60 ? "minuto" : "minutos"}`} por pregunta
              </option>
            ))}
          </select>
          <span className="text-xs text-muted">
            Al acabarse el tiempo pasa sola a la siguiente y no se puede regresar. Deja poco margen para fotografiar la
            pregunta y consultarla en otra app o con una IA.
          </span>
        </label>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-xs font-bold text-navy">¿Qué ve el estudiante al terminar?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {REVIEW_OPTIONS.map((o) => (
              <label
                key={o.value}
                className="flex cursor-pointer items-start gap-2.5 rounded-control border border-line bg-white px-3 py-2.5 has-[:checked]:border-cobalt has-[:checked]:bg-sky-l/35"
              >
                <input
                  type="radio"
                  name="reviewMode"
                  value={o.value}
                  defaultChecked={quiz.settings.reviewMode === o.value}
                  className="mt-0.5 size-4 shrink-0 accent-cobalt"
                />
                <span>
                  <span className="block text-sm font-bold text-navy">{o.label}</span>
                  <span className="block text-xs text-muted">{o.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs text-muted">
          <ShieldCheck className="size-4 text-green-solid" aria-hidden />
          Los cambios quedan en la auditoría. Los intentos ya en curso conservan su hora límite.
        </p>
        <button type="submit" disabled={pending || overWeight} className={pillButtonClass({ variant: "navy" })}>
          <Save aria-hidden /> {pending ? "Guardando…" : "Guardar configuración"}
        </button>
      </div>
    </form>
  );
}

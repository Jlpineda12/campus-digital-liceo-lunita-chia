"use client";

import { Accessibility, Download, Eye, Search, Send } from "lucide-react";
import { useActionState, useEffect, useId, useMemo, useState, useTransition } from "react";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import type { QuestionType } from "@/db/schema/aula";
import type { AulaActionState } from "@/modules/aula/actions";
import { ITEM_VERDICT_META } from "@/modules/aula/quizzes/analysis";
import { deleteBankItemAction, importBankItemsAction } from "@/modules/aula/quizzes/bank-actions";
import { countWords, GRADE_POLICY_LABELS, plainPrompt, QUESTION_TYPE_LABELS } from "@/modules/aula/quizzes/engine";
import type { BankItemView, PendingReview, TeacherQuizData } from "@/modules/aula/quizzes/queries";
import { gradeQuizAttemptAction, setAccommodationAction } from "@/modules/aula/quizzes/review-actions";
import { mathToPlain } from "@/modules/aula/quizzes/math";
import { MathText } from "./MathText";
import { stableDateTimeFormat } from "@/components/ui/stable-date-format";

const INITIAL: AulaActionState = { status: "idle" };

const dateFormat = stableDateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

const DIFFICULTY_LABEL = { BASICO: "Básica", MEDIO: "Media", ALTO: "Alta" } as const;

function useToastOnResult(state: AulaActionState, okTitle: string, errTitle: string) {
  useEffect(() => {
    if (state.status === "success") emitToast({ title: okTitle, description: state.message, tone: "success" });
    else if (state.status === "error" && state.message) emitToast({ title: errTitle, description: state.message, tone: "error" });
  }, [state, okTitle, errTitle]);
}

function scoreTone(score: number): string {
  return score >= 4.6 ? "text-green-solid" : score >= 4.0 ? "text-sky-solid" : score >= 3.0 ? "text-orange-solid" : "text-red-solid";
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="card bg-white text-center text-sm text-muted">{children}</p>;
}

/* ===========================================================================
   Banco de preguntas
   =========================================================================== */

function DeleteBankItem({ itemId }: { itemId: string }) {
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const action = (fd: FormData) =>
    startTransition(async () => {
      const res = await deleteBankItemAction(INITIAL, fd);
      if (res.status === "success") emitToast({ title: "Quitada del banco", tone: "info" });
      else emitToast({ title: "No se pudo quitar", description: res.message ?? "Intenta de nuevo.", tone: "error" });
    });
  if (!confirm) {
    return (
      <button type="button" onClick={() => setConfirm(true)} className="text-xs font-bold text-red-solid hover:underline">
        Quitar del banco
      </button>
    );
  }
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="itemId" value={itemId} />
      <span className="text-xs text-muted">¿Seguro? Las preguntas ya usadas en exámenes se conservan.</span>
      <button type="submit" disabled={pending} className="text-xs font-bold text-red-solid hover:underline">
        Sí, quitar
      </button>
      <button type="button" onClick={() => setConfirm(false)} className="text-xs font-bold text-muted hover:underline">
        No
      </button>
    </form>
  );
}

export function BankPicker({
  courseAssignmentId,
  activityId,
  items,
}: {
  courseAssignmentId: string;
  activityId: string;
  items: BankItemView[];
}) {
  const fid = useId();
  const [state, action, pending] = useActionState(importBankItemsAction, INITIAL);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<QuestionType | "">("");
  const [onlyGrade, setOnlyGrade] = useState(true);
  const [onlyMine, setOnlyMine] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  useToastOnResult(state, "Preguntas importadas", "No se pudo importar");

  // Tras importar, limpia la selección para evitar dobles importaciones (ajuste durante el render).
  const [handled, setHandled] = useState(state);
  if (handled !== state) {
    setHandled(state);
    if (state.status === "success") setSelected([]);
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (it) =>
        (!type || it.type === type) &&
        (!onlyGrade || it.sameGrade) &&
        (!onlyMine || it.isMine) &&
        (!q || `${it.prompt} ${it.competency} ${it.answerSummary}`.toLowerCase().includes(q)),
    );
  }, [items, query, type, onlyGrade, onlyMine]);

  if (items.length === 0) {
    return (
      <EmptyNote>
        El banco de esta materia está vacío. Al crear preguntas deja marcado «Guardar también en el banco» y podrás reutilizarlas en otros
        cursos y años.
      </EmptyNote>
    );
  }

  return (
    <form action={action} className="card grid gap-4 bg-white">
      <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
      <input type="hidden" name="activityId" value={activityId} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1">
          <label htmlFor={`${fid}-q`} className="sr-only">
            Buscar en el banco
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            id={`${fid}-q`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por enunciado, tema o respuesta"
            className="input min-h-10 pl-9"
          />
        </div>
        <label htmlFor={`${fid}-t`} className="sr-only">
          Tipo
        </label>
        <select id={`${fid}-t`} value={type} onChange={(e) => setType(e.target.value as QuestionType | "")} className="input min-h-10 w-auto">
          <option value="">Todos los tipos</option>
          {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap gap-4 text-xs font-semibold text-navy">
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={onlyGrade} onChange={(e) => setOnlyGrade(e.target.checked)} className="size-4 accent-cobalt" />
          Solo este grado
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="size-4 accent-cobalt" />
          Solo mis preguntas
        </label>
        <span className="text-muted">
          {filtered.length} de {items.length}
        </span>
      </div>

      <ul className="grid max-h-[32rem] gap-2 overflow-y-auto pr-1">
        {filtered.map((it) => {
          const checked = selected.includes(it.id);
          return (
            <li
              key={it.id}
              className={`grid gap-1.5 rounded-control border px-3 py-2.5 ${checked ? "border-cobalt bg-sky-l/30" : "border-line bg-white"}`}
            >
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  name="itemId"
                  value={it.id}
                  checked={checked}
                  onChange={() => setSelected((s) => (checked ? s.filter((x) => x !== it.id) : [...s, it.id].slice(0, 60)))}
                  className="mt-1 size-4 shrink-0 accent-cobalt"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-navy"><MathText text={plainPrompt(it.prompt)} /></span>
                  <span className="mt-0.5 block truncate text-xs text-green-solid">✓ {it.answerSummary}</span>
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-1.5 pl-7 text-xs">
                <Chip tone="sky">{QUESTION_TYPE_LABELS[it.type]}</Chip>
                <Chip tone="blue">{DIFFICULTY_LABEL[it.difficulty]}</Chip>
                {it.competency && <Chip tone="purple">{it.competency}</Chip>}
                <span className="text-muted">
                  {it.gradeName} · {it.points} pts · usada {it.timesUsed} {it.timesUsed === 1 ? "vez" : "veces"}
                  {it.isMine ? (it.isShared ? " · tuya (compartida)" : " · tuya (privada)") : ""}
                </span>
                {it.isMine && (
                  <span className="ml-auto">
                    <DeleteBankItem itemId={it.id} />
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p className="text-xs text-muted">Las preguntas repetidas se omiten. Máximo 60 por vez.</p>
        <button type="submit" disabled={pending || selected.length === 0} className={pillButtonClass({ variant: "navy", size: "sm" })}>
          <Download aria-hidden /> {pending ? "Importando…" : `Importar ${selected.length || ""} al examen`}
        </button>
      </div>
    </form>
  );
}

/* ===========================================================================
   Calificación de preguntas abiertas
   =========================================================================== */

function ReviewCard({ courseAssignmentId, review }: { courseAssignmentId: string; review: PendingReview }) {
  // El aviso se emite aquí (no en un efecto): al publicar, la tarjeta desaparece de la lista.
  const [pending, startTransition] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(async () => {
          const res = await gradeQuizAttemptAction(INITIAL, fd);
          if (res.status === "success") emitToast({ title: "Calificación guardada", description: res.message, tone: "success" });
          else emitToast({ title: "No se pudo calificar", description: res.message ?? "Intenta de nuevo.", tone: "error" });
        });
      }}
      className="card grid gap-4 bg-white"
    >
      <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
      <input type="hidden" name="attemptId" value={review.attemptId} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-base font-black text-navy">{review.studentName}</p>
          <p className="text-xs text-muted">
            Intento #{review.attemptNumber}
            {review.submittedAt ? ` · ${dateFormat.format(new Date(review.submittedAt))}` : ""} · automáticas: {review.autoEarned}/
            {review.totalPoints - review.items.reduce((s, i) => s + i.maxPoints, 0)} pts
          </p>
        </div>
        <Chip tone="purple">{review.items.length} por calificar</Chip>
      </div>

      {review.items.map((item) => {
        const words = countWords(item.answer);
        return (
          <div key={item.questionId} className="grid gap-2 rounded-control border border-line p-3">
            <p className="text-sm font-bold text-navy"><MathText text={plainPrompt(item.prompt)} /></p>
            {item.guide && (
              <p className="rounded-control bg-cloud/70 px-3 py-1.5 text-xs text-navy">
                <strong>Tu guía:</strong> {item.guide}
              </p>
            )}
            <p className="max-h-64 overflow-y-auto rounded-control border border-line-2 bg-bg-2/50 px-3 py-2 text-sm leading-relaxed whitespace-pre-line text-ink-2">
              {item.answer.trim() || <em className="text-muted">Sin respuesta</em>}
            </p>
            <p className={`text-xs tabular-nums ${item.minWords > 0 && words < item.minWords ? "font-bold text-orange-solid" : "text-muted"}`}>
              {words} palabras{item.minWords > 0 ? ` · mínimo sugerido ${item.minWords}` : ""}
            </p>
            <div className="grid gap-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <label className="grid gap-1 text-xs font-bold text-navy">
                Puntos (máx. {item.maxPoints})
                <input
                  name={`points_${item.questionId}`}
                  inputMode="decimal"
                  required
                  defaultValue={item.grade ? String(item.grade.points) : ""}
                  placeholder={`0 – ${item.maxPoints}`}
                  className="input min-h-10 tabular-nums"
                />
              </label>
              <label className="grid gap-1 text-xs font-bold text-navy">
                Comentario para el estudiante (opcional)
                <input
                  name={`comment_${item.questionId}`}
                  maxLength={1000}
                  defaultValue={item.grade?.comment ?? ""}
                  className="input min-h-10 font-normal"
                  placeholder="¿Qué hizo bien y qué puede mejorar?"
                />
              </label>
            </div>
          </div>
        );
      })}

      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={pillButtonClass({ variant: "navy", size: "sm" })}>
          <Send aria-hidden /> {pending ? "Guardando…" : "Guardar y publicar nota"}
        </button>
      </div>
    </form>
  );
}

export function EssayReviewPanel({ courseAssignmentId, data }: { courseAssignmentId: string; data: TeacherQuizData }) {
  if (data.pendingReviews.length === 0) {
    return <EmptyNote>No hay respuestas abiertas pendientes. ¡Todo al día!</EmptyNote>;
  }
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">
        Al guardar, la nota final del intento se calcula sola
        {data.quiz.syncToSiga ? " y se sube a SIGA según el tipo de nota configurado." : "."}
      </p>
      {data.pendingReviews.map((r) => (
        <ReviewCard key={r.attemptId} courseAssignmentId={courseAssignmentId} review={r} />
      ))}
    </div>
  );
}

/* ===========================================================================
   Resultados del grupo
   =========================================================================== */

export function ResultsPanel({ data }: { data: TeacherQuizData }) {
  const { roster, quiz } = data;
  const graded = roster.filter((r) => r.policyScore !== null);
  const avg = graded.length ? graded.reduce((s, r) => s + (r.policyScore ?? 0), 0) / graded.length : null;
  const passed = graded.filter((r) => (r.policyScore ?? 0) >= 3).length;
  const pending = roster.filter((r) => r.attempts.length === 0 && !r.inProgress).length;

  const stats = [
    { label: "Presentaron", value: `${graded.length}/${roster.length}` },
    { label: "Promedio", value: avg !== null ? avg.toFixed(1) : "—" },
    { label: "Aprobaron", value: graded.length ? `${Math.round((passed / graded.length) * 100)}%` : "—" },
    { label: "Sin presentar", value: String(pending) },
  ];

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 overflow-hidden rounded-card border border-line bg-white sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="border-line px-4 py-3 not-last:border-b sm:not-last:border-r sm:not-last:border-b-0">
            <dt className="text-[0.7rem] font-bold tracking-wider text-muted uppercase">{s.label}</dt>
            <dd className="mt-1 text-xl font-black text-navy tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">
        Nota que cuenta: <strong>{GRADE_POLICY_LABELS[quiz.settings.gradePolicy].toLowerCase()}</strong>
        {quiz.syncToSiga && quiz.sigaLabel ? ` · se sube a SIGA (${quiz.sigaLabel})` : " · no se sube a SIGA"}.
      </p>

      <div className="overflow-x-auto rounded-card border border-line bg-white">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="bg-cloud/70 text-left text-xs font-bold text-muted">
            <tr>
              <th scope="col" className="px-4 py-2.5">
                Estudiante
              </th>
              <th scope="col" className="px-3 py-2.5">
                Intentos
              </th>
              <th scope="col" className="px-3 py-2.5">
                Integridad (salidas)
              </th>
              <th scope="col" className="px-3 py-2.5">
                Estado
              </th>
              <th scope="col" className="px-4 py-2.5 text-right">
                Nota
              </th>
            </tr>
          </thead>
          <tbody>
            {roster.map((r) => {
              const focus = r.attempts.reduce((s, a) => s + a.focusLossCount, 0);
              const blocked = r.attempts.reduce((s, a) => s + a.blockedActionsCount, 0);
              const autoClosed = r.attempts.some((a) => a.closedReason === "FOCUS_LIMIT");
              const review = r.attempts.some((a) => a.needsReview);
              return (
                <tr key={r.enrollmentId} className="border-t border-line">
                  <th scope="row" className="px-4 py-2.5 text-left font-semibold text-navy">
                    {r.studentName}
                    {r.accommodation && (
                      <span className="ml-2 inline-flex align-middle" title="Tiene ajustes PIAR">
                        <Accessibility className="size-3.5 text-purple-solid" aria-label="Con ajustes PIAR" />
                      </span>
                    )}
                  </th>
                  <td className="px-3 py-2.5 text-muted tabular-nums">
                    {r.attempts
                      .filter((a) => a.submittedAt)
                      .map((a) => (a.finalScore !== null ? a.finalScore.toFixed(1) : "…"))
                      .join(" · ") || "—"}
                  </td>
                  <td className={`px-3 py-2.5 tabular-nums ${focus >= 3 || autoClosed ? "font-bold text-orange-solid" : "text-muted"}`}>
                    <span className="sr-only">Salidas: </span>
                    {focus || "—"}
                    {blocked > 0 && (
                      <span className="ml-1.5 text-xs font-semibold text-muted" title="Intentos de copiar, pegar o imprimir bloqueados">
                        · {blocked} bloq.
                      </span>
                    )}
                    {autoClosed && <span className="block text-xs font-bold">Enviado por salidas</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.inProgress ? (
                      <Chip tone="blue">Presentando</Chip>
                    ) : review ? (
                      <Chip tone="purple">Por calificar</Chip>
                    ) : r.attempts.length > 0 ? (
                      <Chip tone="green">Terminado</Chip>
                    ) : (
                      <span className="text-xs text-muted">Pendiente</span>
                    )}
                  </td>
                  <td className={`px-4 py-2.5 text-right text-base font-black tabular-nums ${r.policyScore !== null ? scoreTone(r.policyScore) : "text-muted"}`}>
                    {r.policyScore !== null ? r.policyScore.toFixed(1) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ===========================================================================
   Análisis de preguntas
   =========================================================================== */

const VERDICT_CLS = {
  green: "bg-green-l text-green-solid",
  sky: "bg-sky-l text-sky-solid",
  orange: "bg-orange-l text-orange-solid",
  red: "bg-red-l text-red-solid",
  neutral: "bg-cloud text-muted",
} as const;

export function ItemAnalysisPanel({ data }: { data: TeacherQuizData }) {
  const byId = new Map(data.questions.map((q) => [q.id, q]));
  if (data.questions.length === 0) return <EmptyNote>Agrega preguntas para ver su análisis.</EmptyNote>;
  const withData = data.analysis.filter((a) => a.n > 0).length;

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">
        Se analiza el último intento de cada estudiante.{" "}
        {withData === 0
          ? "Aún no hay intentos terminados."
          : "La discriminación compara al 27 % con mejor nota contra el 27 % con menor nota (necesita 6 intentos o más)."}
      </p>
      <ol className="grid gap-3">
        {data.analysis.map((a, i) => {
          const q = byId.get(a.questionId);
          if (!q) return null;
          const meta = ITEM_VERDICT_META[a.verdict];
          const distractor = a.topDistractorId ? q.shape.options.find((o) => o.id === a.topDistractorId)?.label : null;
          const totalChoices = Object.values(a.optionCounts).reduce((s, n) => s + n, 0);
          const correctIds = new Set(q.spec && "correct" in q.spec ? q.spec.correct : []);
          return (
            <li key={a.questionId} className="card grid gap-3 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 text-sm font-bold text-navy">
                  <span className="mr-2 text-muted tabular-nums">{i + 1}.</span>
                  <MathText text={plainPrompt(q.prompt)} />
                </p>
                <span className={`rounded-pill px-2.5 py-0.5 text-xs font-bold ${VERDICT_CLS[meta.tone]}`} title={meta.hint}>
                  {meta.label}
                </span>
              </div>
              {a.n > 0 && (
                <>
                  <div className="grid gap-1">
                    <div className="flex justify-between text-xs text-muted">
                      <span>Acierto del grupo</span>
                      <span className="font-bold text-navy tabular-nums">{Math.round(a.difficulty * 100)}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
                      <div className="h-full rounded-full bg-cobalt" style={{ width: `${Math.round(a.difficulty * 100)}%` }} />
                    </div>
                  </div>
                  {totalChoices > 0 && q.shape.options.length > 0 && q.type !== "MATCHING" && q.type !== "ORDERING" && (
                    <ul className="grid gap-1 text-xs">
                      {q.shape.options.map((o) => {
                        const n = a.optionCounts[o.id] ?? 0;
                        const pct = Math.round((n / totalChoices) * 100);
                        return (
                          <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_6rem_2.5rem] items-center gap-2">
                            <span className={`truncate ${correctIds.has(o.id) ? "font-bold text-green-solid" : "text-ink-2"}`}>
                              {correctIds.has(o.id) ? "✓ " : ""}
                              <MathText text={o.label} />
                            </span>
                            <span className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                              <span
                                className={`block h-full rounded-full ${correctIds.has(o.id) ? "bg-green-solid" : "bg-orange-solid/70"}`}
                                style={{ width: `${pct}%` }}
                              />
                            </span>
                            <span className="text-right text-muted tabular-nums">{n}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="text-xs text-muted">
                    {a.n} {a.n === 1 ? "respuesta" : "respuestas"}
                    {a.discrimination !== null ? ` · discriminación ${a.discrimination.toFixed(2)}` : ""}
                    {distractor ? ` · distractor más elegido: «${mathToPlain(distractor)}»` : ""}
                    {a.topWrongText ? ` · error más común: «${a.topWrongText}»` : ""}
                  </p>
                  <p className="text-xs text-navy">{meta.hint}</p>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ===========================================================================
   Ajustes razonables (PIAR)
   =========================================================================== */

function AccommodationRow({ courseAssignmentId, row }: { courseAssignmentId: string; row: TeacherQuizData["roster"][number] }) {
  const [state, action, pending] = useActionState(setAccommodationAction, INITIAL);
  const fid = useId();
  useToastOnResult(state, "Ajuste guardado", "No se pudo guardar el ajuste");
  const acc = row.accommodation;
  return (
    <form action={action} className="grid gap-2 border-t border-line px-4 py-3 first:border-t-0 md:grid-cols-[minmax(0,1.2fr)_8rem_8rem_minmax(0,1.5fr)_auto] md:items-end">
      <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
      <input type="hidden" name="enrollmentId" value={row.enrollmentId} />
      <p className="text-sm font-semibold text-navy md:pb-2.5">{row.studentName}</p>
      <label htmlFor={`${fid}-t`} className="grid gap-1 text-xs font-bold text-navy">
        Tiempo extra
        <select id={`${fid}-t`} name="extraTimePercent" defaultValue={String(acc?.extraTimePercent ?? 0)} className="input min-h-10">
          {[0, 25, 50, 75, 100].map((v) => (
            <option key={v} value={v}>
              {v === 0 ? "Ninguno" : `+${v}%`}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${fid}-a`} className="grid gap-1 text-xs font-bold text-navy">
        Intentos extra
        <select id={`${fid}-a`} name="extraAttempts" defaultValue={String(acc?.extraAttempts ?? 0)} className="input min-h-10">
          {[0, 1, 2, 3].map((v) => (
            <option key={v} value={v}>
              {v === 0 ? "Ninguno" : `+${v}`}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${fid}-n`} className="grid gap-1 text-xs font-bold text-navy">
        Ajuste (solo personal)
        <input
          id={`${fid}-n`}
          name="note"
          maxLength={300}
          defaultValue={acc?.note ?? ""}
          className="input min-h-10 font-normal"
          placeholder="Ej. Lectura en voz alta y pausas"
        />
      </label>
      <button type="submit" disabled={pending} className={pillButtonClass({ variant: "outline", size: "sm" })}>
        {pending ? "…" : "Guardar"}
      </button>
    </form>
  );
}

export function AccommodationsPanel({ courseAssignmentId, data }: { courseAssignmentId: string; data: TeacherQuizData }) {
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? data.roster : data.roster.filter((r) => r.accommodation);
  return (
    <div className="grid gap-4">
      <p className="flex items-start gap-2 rounded-control border border-purple-solid/30 bg-purple-l/35 px-3 py-2 text-xs text-navy">
        <Eye className="mt-0.5 size-4 shrink-0 text-purple-solid" aria-hidden />
        Los ajustes aplican a todos los cuestionarios de este curso. Registra solo el ajuste, nunca diagnósticos (Ley 1581). Ni familias ni
        compañeros ven esta información.
      </p>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">
          {data.roster.filter((r) => r.accommodation).length} estudiante(s) con ajustes.
        </p>
        <button type="button" onClick={() => setShowAll((v) => !v)} className={pillButtonClass({ variant: "outline", size: "sm" })}>
          <Accessibility aria-hidden /> {showAll ? "Ver solo con ajustes" : "Agregar ajuste a un estudiante"}
        </button>
      </div>
      {rows.length > 0 ? (
        <div className="overflow-hidden rounded-card border border-line bg-white">
          {rows.map((r) => (
            <AccommodationRow key={r.enrollmentId} courseAssignmentId={courseAssignmentId} row={r} />
          ))}
        </div>
      ) : (
        <EmptyNote>Nadie tiene ajustes todavía.</EmptyNote>
      )}
    </div>
  );
}


"use client";

import {
  Accessibility,
  BarChart3,
  BookmarkPlus,
  CheckCircle2,
  ClipboardCheck,
  Library,
  ListChecks,
  Plus,
  Settings2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useActionState, useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import type { AulaActionState } from "@/modules/aula/actions";
import { deleteQuizQuestionAction } from "@/modules/aula/quizzes/actions";
import { saveQuestionToBankAction } from "@/modules/aula/quizzes/bank-actions";
import { GRADE_POLICY_LABELS, isManualType, plainPrompt, QUESTION_TYPE_LABELS, type QuestionSpec } from "@/modules/aula/quizzes/engine";
import type { BankItemView, TeacherQuestion, TeacherQuizData } from "@/modules/aula/quizzes/queries";
import { OPTION_LETTERS } from "./quiz/QuestionInput";
import { MathText } from "./quiz/MathText";
import { mathToPlain } from "@/modules/aula/quizzes/math";
import { QuestionComposer } from "./quiz/QuestionComposer";
import { QuizSettingsForm } from "./quiz/QuizSettingsForm";
import { AccommodationsPanel, BankPicker, EssayReviewPanel, ItemAnalysisPanel, ResultsPanel } from "./quiz/TeacherPanels";

const INITIAL: AulaActionState = { status: "idle" };
const DIFFICULTY_LABEL = { BASICO: "Básica", MEDIO: "Media", ALTO: "Alta" } as const;

type Tab = "preguntas" | "configuracion" | "resultados" | "calificar" | "analisis" | "piar";
const TAB_IDS: readonly Tab[] = ["preguntas", "configuracion", "piar", "calificar", "resultados", "analisis"];
interface TabGroupDef {
  label: string;
  tabs: Array<{ id: Tab; label: string; icon: typeof ListChecks; badge?: number; hidden?: boolean }>;
}
const isTab = (value: string | null): value is Tab => value !== null && (TAB_IDS as readonly string[]).includes(value);

function keySummary(spec: QuestionSpec | null): string {
  if (!spec) return "";
  switch (spec.type) {
    case "SINGLE_CHOICE":
    case "MULTI_CHOICE":
    case "TRUE_FALSE":
      return spec.options
        .map((o, i) => (spec.correct.includes(o.id) ? `${OPTION_LETTERS[i]}. ${mathToPlain(o.label)}` : null))
        .filter(Boolean)
        .join(" · ");
    case "MATCHING":
      return spec.left.map((l) => mathToPlain(`${l.label} → ${spec.right.find((r) => r.id === spec.pairs[l.id])?.label ?? "?"}`)).join(" · ");
    case "ORDERING":
      return spec.items.map((i) => i.label).join(" → ");
    case "FILL_BLANK":
      return spec.accepted.map((v) => v.join(" / ")).join(" · ");
    case "NUMERIC":
      return `${spec.value}${spec.unit ? ` ${spec.unit}` : ""}${spec.tolerance ? ` (±${spec.tolerance})` : ""}`;
    case "SHORT_TEXT":
      return spec.accepted.join(" / ");
    case "ESSAY":
      return spec.guide ? `Guía: ${spec.guide}` : `Calificación docente${spec.minWords ? ` · mín. ${spec.minWords} palabras` : ""}`;
  }
}

function DeleteQuestionButton({ courseAssignmentId, questionId }: { courseAssignmentId: string; questionId: string }) {
  // Aviso emitido tras la acción: al eliminar, esta tarjeta desaparece y un efecto no alcanzaría a correr.
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const action = (fd: FormData) =>
    startTransition(async () => {
      const res = await deleteQuizQuestionAction(INITIAL, fd);
      if (res.status === "success") emitToast({ title: "Pregunta eliminada", tone: "info" });
      else emitToast({ title: "No pudimos quitarla", description: res.message ?? "Intenta de nuevo.", tone: "error" });
    });

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-label="Eliminar pregunta"
        className="grid size-9 place-items-center rounded-control text-muted hover:bg-red-l hover:text-red-solid"
      >
        <Trash2 className="size-4" aria-hidden />
      </button>
    );
  }
  return (
    <form action={action} className="flex items-center gap-1.5">
      <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
      <input type="hidden" name="questionId" value={questionId} />
      <button type="submit" disabled={pending} className={pillButtonClass({ variant: "red", size: "sm" })}>
        {pending ? "…" : "Eliminar"}
      </button>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        aria-label="Cancelar"
        className="grid size-9 place-items-center rounded-control text-muted hover:bg-cloud"
      >
        <X className="size-4" aria-hidden />
      </button>
    </form>
  );
}

function SaveToBankButton({ courseAssignmentId, questionId }: { courseAssignmentId: string; questionId: string }) {
  const [state, action, pending] = useActionState(saveQuestionToBankAction, INITIAL);
  useEffect(() => {
    if (state.status === "success") emitToast({ title: "Guardada en el banco", description: state.message, tone: "success" });
    else if (state.status === "error" && state.message) emitToast({ title: "No se pudo guardar", description: state.message, tone: "error" });
  }, [state]);
  return (
    <form action={action}>
      <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
      <input type="hidden" name="questionId" value={questionId} />
      <button
        type="submit"
        disabled={pending}
        title="Guardar en el banco de la materia"
        aria-label="Guardar en el banco de la materia"
        className="grid size-9 place-items-center rounded-control text-muted hover:bg-sky-l hover:text-sky-solid"
      >
        <BookmarkPlus className="size-4" aria-hidden />
      </button>
    </form>
  );
}

function TeacherQuestionCard({
  index,
  question,
  courseAssignmentId,
  canManage,
}: {
  index: number;
  question: TeacherQuestion;
  courseAssignmentId: string;
  canManage: boolean;
}) {
  const key = keySummary(question.spec);
  const manual = isManualType(question.type);
  return (
    <li className="card grid gap-2.5 bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-control bg-navy text-xs font-black text-white tabular-nums">
          {index + 1}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold whitespace-pre-line text-navy"><MathText text={plainPrompt(question.prompt)} /></p>
          {key && (
            <p className={`mt-1 text-xs ${manual ? "text-purple-solid" : "text-green-solid"}`}>
              {manual ? "" : "✓ "}
              {key}
            </p>
          )}
        </div>
        {question.hasImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/aula/archivos?tipo=quiz-imagen&id=${question.id}`}
            alt={question.imageAlt || ""}
            className="hidden h-14 w-auto shrink-0 rounded border border-line object-contain sm:block"
          />
        )}
        {canManage && (
          <div className="flex shrink-0 items-center">
            {question.inBank ? (
              <span title="Ya está en el banco" className="grid size-9 place-items-center text-sky-solid">
                <Library className="size-4" aria-label="En el banco" />
              </span>
            ) : (
              <SaveToBankButton courseAssignmentId={courseAssignmentId} questionId={question.id} />
            )}
            <DeleteQuestionButton courseAssignmentId={courseAssignmentId} questionId={question.id} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pl-10 text-xs">
        <Chip tone={manual ? "purple" : "sky"}>{QUESTION_TYPE_LABELS[question.type]}</Chip>
        <Chip tone="blue">{DIFFICULTY_LABEL[question.difficulty]}</Chip>
        {question.competency && <Chip tone="yellow">{question.competency}</Chip>}
        <span className="font-bold text-muted tabular-nums">
          {question.points} {question.points === 1 ? "punto" : "puntos"}
        </span>
      </div>
    </li>
  );
}

/** Espacio del docente: preguntas, configuración (con tipo de nota SIGA), resultados, calificación, análisis y PIAR. */
export function QuizBuilderPanel({
  courseAssignmentId,
  data,
  canManage,
  bank,
  initialView,
}: {
  courseAssignmentId: string;
  data: TeacherQuizData;
  canManage: boolean;
  bank: BankItemView[];
  /** Valor de `?vista=` (pestaña abierta al cargar). */
  initialView?: string;
}) {
  const { quiz, questions, pendingReviews } = data;
  // La pestaña vive en la URL (?vista=…): se puede recargar o compartir sin perderla.
  const [tab, setTabState] = useState<Tab>(() =>
    isTab(initialView ?? null)
      ? (initialView as Tab)
      : canManage && pendingReviews.length > 0 && questions.length > 0
        ? "calificar"
        : "preguntas",
  );
  const tabRefs = useRef(new Map<Tab, HTMLButtonElement>());
  const setTab = (next: Tab) => {
    setTabState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("vista", next);
    window.history.replaceState(window.history.state, "", url);
  };
  const [adding, setAdding] = useState<"none" | "new" | "bank">(questions.length === 0 && canManage ? "new" : "none");

  const totalPoints = questions.reduce((s, q) => s + q.points, 0);
  const manualCount = questions.filter((q) => isManualType(q.type)).length;
  const drawn = quiz.settings.drawCount && quiz.settings.drawCount < questions.length ? quiz.settings.drawCount : null;

  const tabGroupDefs: TabGroupDef[] = [
    {
      label: "Diseñar",
      tabs: [
        { id: "preguntas", label: "Preguntas", icon: ListChecks, badge: questions.length },
        { id: "configuracion", label: "Configuración y nota", icon: Settings2, hidden: !canManage },
        { id: "piar", label: "Ajustes PIAR", icon: Accessibility, hidden: !canManage },
      ],
    },
    {
      label: "Revisar",
      tabs: [
        { id: "calificar", label: "Por calificar", icon: ClipboardCheck, badge: pendingReviews.length, hidden: !canManage },
        { id: "resultados", label: "Resultados", icon: Users },
        { id: "analisis", label: "Análisis", icon: BarChart3 },
      ],
    },
  ];
  const tabGroups = tabGroupDefs
    .map((g) => ({ ...g, tabs: g.tabs.filter((t) => !t.hidden) }))
    .filter((g) => g.tabs.length > 0);
  const visibleTabs = tabGroups.flatMap((g) => g.tabs.map((t) => t.id));

  // Patrón de pestañas WAI-ARIA: flechas, Inicio y Fin mueven el foco y activan la pestaña.
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = visibleTabs.indexOf(tab);
    const target =
      event.key === "ArrowRight"
        ? visibleTabs[(index + 1) % visibleTabs.length]
        : event.key === "ArrowLeft"
          ? visibleTabs[(index - 1 + visibleTabs.length) % visibleTabs.length]
          : event.key === "Home"
            ? visibleTabs[0]
            : event.key === "End"
              ? visibleTabs.at(-1)
              : undefined;
    if (!target) return;
    event.preventDefault();
    setTab(target);
    tabRefs.current.get(target)?.focus();
  };

  return (
    <div className="grid gap-5">
      <section aria-label="Resumen del examen" className="card flex flex-wrap items-center gap-x-6 gap-y-3 bg-white">
        <div>
          <p className="text-[0.7rem] font-bold tracking-wider text-muted uppercase">Preguntas</p>
          <p className="text-lg font-black text-navy tabular-nums">
            {drawn ? `${drawn} de ${questions.length}` : questions.length}
            <span className="ml-1 text-xs font-bold text-muted">· {totalPoints} pts</span>
          </p>
        </div>
        <div>
          <p className="text-[0.7rem] font-bold tracking-wider text-muted uppercase">Tiempo · intentos</p>
          <p className="text-lg font-black text-navy tabular-nums">
            {quiz.timeLimitMinutes ? `${quiz.timeLimitMinutes} min` : "Libre"} · {quiz.maxAttempts}
          </p>
        </div>
        <div className="min-w-[13rem] flex-1">
          <p className="text-[0.7rem] font-bold tracking-wider text-muted uppercase">Tipo de nota</p>
          {quiz.syncToSiga && quiz.sigaLabel ? (
            <p className="text-sm font-bold text-navy">
              <CheckCircle2 className="mr-1.5 inline size-4 align-[-3px] text-green-solid" aria-hidden />
              Sube sola a SIGA · {quiz.sigaLabel} · {GRADE_POLICY_LABELS[quiz.settings.gradePolicy].toLowerCase()}
            </p>
          ) : (
            <p className="text-sm font-semibold text-muted">
              Solo en Órbita Virtual
              {canManage && (
                <button type="button" onClick={() => setTab("configuracion")} className="ml-2 font-bold text-sky-solid hover:underline">
                  Configurar subida a SIGA
                </button>
              )}
            </p>
          )}
        </div>
        {manualCount > 0 && (
          <Chip tone="purple">
            {manualCount} abierta{manualCount === 1 ? "" : "s"} · calificación docente
          </Chip>
        )}
      </section>

      <div className="quiz-tabs" role="tablist" aria-label="Secciones del examen">
        {tabGroups.map((group) => (
          <div key={group.label} className="quiz-tabs__group" role="presentation">
            <span className="quiz-tabs__label" aria-hidden>
              {group.label}
            </span>
            {group.tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    if (el) tabRefs.current.set(t.id, el);
                    else tabRefs.current.delete(t.id);
                  }}
                  type="button"
                  role="tab"
                  id={`quiz-tab-${t.id}`}
                  aria-selected={active}
                  aria-controls={`quiz-panel-${t.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setTab(t.id)}
                  onKeyDown={onTabKeyDown}
                  className="quiz-tab"
                >
                  <Icon aria-hidden />
                  {t.label}
                  {t.badge ? (
                    <span className={`quiz-tab__count ${t.id === "calificar" ? "quiz-tab__count--alert" : ""}`}>
                      {t.badge}
                      <span className="sr-only">{t.id === "calificar" ? " por calificar" : " preguntas"}</span>
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div role="tabpanel" id={`quiz-panel-${tab}`} aria-labelledby={`quiz-tab-${tab}`} tabIndex={0} className="grid gap-4 focus-visible:outline-none">
        {tab === "preguntas" && (
          <>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setAdding((a) => (a === "new" ? "none" : "new"))}
                  aria-expanded={adding === "new"}
                  className={pillButtonClass({ variant: adding === "new" ? "navy" : "outline", size: "sm" })}
                >
                  <Plus aria-hidden /> Nueva pregunta
                </button>
                <button
                  type="button"
                  onClick={() => setAdding((a) => (a === "bank" ? "none" : "bank"))}
                  aria-expanded={adding === "bank"}
                  className={pillButtonClass({ variant: adding === "bank" ? "navy" : "outline", size: "sm" })}
                >
                  <Library aria-hidden /> Desde el banco ({bank.length})
                </button>
              </div>
            )}
            {canManage && adding === "new" && <QuestionComposer courseAssignmentId={courseAssignmentId} activityId={quiz.id} />}
            {canManage && adding === "bank" && <BankPicker courseAssignmentId={courseAssignmentId} activityId={quiz.id} items={bank} />}

            {questions.length === 0 ? (
              <p className="card bg-white text-center text-sm text-muted">
                Aún no hay preguntas. Los estudiantes verán el examen cuando agregues al menos una.
              </p>
            ) : (
              <ol className="grid gap-3">
                {questions.map((q, i) => (
                  <TeacherQuestionCard key={q.id} index={i} question={q} courseAssignmentId={courseAssignmentId} canManage={canManage} />
                ))}
              </ol>
            )}
          </>
        )}
        {tab === "configuracion" && canManage && <QuizSettingsForm courseAssignmentId={courseAssignmentId} data={data} />}
        {tab === "resultados" && <ResultsPanel data={data} />}
        {tab === "calificar" && canManage && <EssayReviewPanel courseAssignmentId={courseAssignmentId} data={data} />}
        {tab === "analisis" && <ItemAnalysisPanel data={data} />}
        {tab === "piar" && canManage && <AccommodationsPanel courseAssignmentId={courseAssignmentId} data={data} />}
      </div>
    </div>
  );
}

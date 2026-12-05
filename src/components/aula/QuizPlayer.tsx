"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  CalendarClock,
  Clock,
  CloudOff,
  CloudUpload,
  Hourglass,
  Link2,
  Maximize2,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useActionState, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Chip } from "@/components/ui/Chip";
import { PerformanceBadge } from "@/components/ui/PerformanceBadge";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import type { AulaActionState } from "@/modules/aula/actions";
import { startQuizAttemptAction, saveQuizProgressAction, submitQuizAttemptAction } from "@/modules/aula/quizzes/actions";
import { effectiveTimeLimit, GRADE_POLICY_LABELS, QUESTION_TYPE_LABELS } from "@/modules/aula/quizzes/engine";
import type { PlayerQuestion, StudentAttemptView, StudentQuizData } from "@/modules/aula/quizzes/queries";
import type { SieeScale } from "@/modules/siga/siee-grades/scale";
import { isAnswered, OPTION_LETTERS, QuestionInput, QuestionPrompt } from "./quiz/QuestionInput";
import { QuestionReview } from "./quiz/QuestionReview";
import { ReadAloudButton } from "./quiz/ReadAloudButton";

const INITIAL: AulaActionState = { status: "idle" };
const AUTOSAVE_DEBOUNCE_MS = 2500;
const AUTOSAVE_HEARTBEAT_MS = 20_000;

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function ScoreRing({ score, percent }: { score: number; percent: number }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = score >= 4.6 ? "#2F7D00" : score >= 4.0 ? "#0369A1" : score >= 3.0 ? "#B45309" : "#B91C1C";
  return (
    <div className="relative grid size-28 shrink-0 place-items-center">
      <svg viewBox="0 0 108 108" className="size-28 -rotate-90" aria-hidden="true">
        <circle cx="54" cy="54" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="9" />
        <circle
          cx="54"
          cy="54"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (clamped / 100) * circumference}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <span className="block text-2xl leading-none font-black text-navy tabular-nums">{score.toFixed(1)}</span>
          <span className="mt-0.5 block text-[0.7rem] font-bold text-muted tabular-nums">{clamped}%</span>
        </div>
      </div>
    </div>
  );
}

function speakableText(q: PlayerQuestion): string {
  const prompt = q.prompt.replace(/\{\{\d+\}\}/g, " espacio en blanco ");
  if (q.type === "MATCHING") {
    return `${prompt}. Elementos: ${q.shape.options.map((o) => o.label).join(", ")}. Parejas posibles: ${q.shape.right.map((o) => o.label).join(", ")}.`;
  }
  if (q.shape.options.length > 0) {
    return `${prompt}. ${q.shape.options.map((o, i) => `Opción ${OPTION_LETTERS[i] ?? i + 1}: ${o.label}`).join(". ")}.`;
  }
  return prompt;
}

/* ===========================================================================
   Intento en curso
   =========================================================================== */

type SaveState = "saved" | "saving" | "offline" | "idle";

function ActiveAttempt({
  courseAssignmentId,
  data,
  attempt,
  questions,
}: {
  courseAssignmentId: string;
  data: StudentQuizData;
  attempt: StudentAttemptView;
  questions: PlayerQuestion[];
}) {
  const { quiz } = data;
  const storageKey = `lunita:quiz:${attempt.id}`;
  const [answers, setAnswers] = useState<Record<string, string[]>>(() => {
    const server = attempt.answers;
    if (typeof window === "undefined") return server;
    try {
      const local = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as Record<string, string[]> | null;
      // Respaldo local (p. ej. se cayó el internet): se usa si tiene más avance que el servidor.
      if (local && Object.keys(local).length > Object.keys(server).length) return local;
    } catch {
      /* respaldo ilegible: se ignora */
    }
    return server;
  });
  const [index, setIndex] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [submitting, startSubmit] = useTransition();
  const [clockOffset] = useState(() => Date.parse(data.serverNow) - Date.now());
  const deadlineMs = attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(() =>
    deadlineMs ? Math.max(0, Math.ceil((deadlineMs - (Date.now() + clockOffset)) / 1000)) : null,
  );

  const answersRef = useRef(answers);
  const dirtyRef = useRef(false);
  const focusLossRef = useRef(0);
  const submittedRef = useRef(false);
  const debounceRef = useRef<number | null>(null);

  const submit = useCallback(
    (reason: "manual" | "time") => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setConfirmOpen(false);
      startSubmit(async () => {
        const res = await submitQuizAttemptAction({
          courseAssignmentId,
          activityId: quiz.id,
          attemptId: attempt.id,
          answersByQuestion: answersRef.current,
          focusLossDelta: Math.min(50, focusLossRef.current),
        });
        if (res.status === "success") {
          try {
            window.localStorage.removeItem(storageKey);
          } catch {
            /* sin almacenamiento local */
          }
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
          emitToast({
            title: reason === "time" ? "Se acabó el tiempo" : "¡Cuestionario enviado!",
            description: res.message,
            tone: "success",
          });
        } else {
          submittedRef.current = false;
          emitToast({ title: "No pudimos enviar", description: res.message ?? "Intenta de nuevo.", tone: "error" });
        }
      });
    },
    [attempt.id, courseAssignmentId, quiz.id, storageKey],
  );

  const flush = useCallback(async () => {
    if (!dirtyRef.current && focusLossRef.current === 0) return;
    if (submittedRef.current) return;
    dirtyRef.current = false;
    const delta = Math.min(50, focusLossRef.current);
    focusLossRef.current -= delta;
    setSaveState("saving");
    try {
      const res = await saveQuizProgressAction({
        courseAssignmentId,
        attemptId: attempt.id,
        answersByQuestion: answersRef.current,
        focusLossDelta: delta,
      });
      if (res.status === "saved") setSaveState("saved");
      else if (res.status === "closed") submit("time");
      else {
        dirtyRef.current = true;
        setSaveState("offline");
      }
    } catch {
      // Sin conexión: queda el respaldo local y se reintenta en el siguiente latido.
      dirtyRef.current = true;
      focusLossRef.current += delta;
      setSaveState("offline");
    }
  }, [attempt.id, courseAssignmentId, submit]);

  function updateAnswer(questionId: string, next: string[]) {
    setAnswers((prev) => {
      const merged = { ...prev, [questionId]: next };
      answersRef.current = merged;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(merged));
      } catch {
        /* almacenamiento lleno o privado */
      }
      return merged;
    });
    dirtyRef.current = true;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => void flush(), AUTOSAVE_DEBOUNCE_MS);
  }

  // Latido de autoguardado + guardado al ocultar la pestaña + registro de salidas en modo examen.
  useEffect(() => {
    const heartbeat = window.setInterval(() => void flush(), AUTOSAVE_HEARTBEAT_MS);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (quiz.settings.examMode) focusLossRef.current += 1;
        void flush();
      } else if (quiz.settings.examMode && focusLossRef.current > 0) {
        emitToast({
          title: "Saliste de la pestaña del examen",
          description: "Queda registrado para tu docente. Sigue respondiendo con calma.",
          tone: "info",
        });
      }
    };
    const onOnline = () => void flush();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [flush, quiz.settings.examMode]);

  // Temporizador con reloj del servidor; al llegar a cero envía solo.
  useEffect(() => {
    if (!deadlineMs) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadlineMs - (Date.now() + clockOffset)) / 1000));
      setSecondsLeft(left);
      if (left === 0) submit("time");
    };
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [deadlineMs, clockOffset, submit]);

  const safeIdx = Math.min(index, questions.length - 1);
  const current = questions[safeIdx]!;
  const answeredCount = questions.filter((q) => isAnswered(q, answers[q.id])).length;
  const lowTime = secondsLeft !== null && secondsLeft <= 120;
  const imgSrc = `/api/aula/archivos?tipo=quiz-imagen&id=${current.id}`;

  return (
    <section aria-label="Cuestionario en curso" className="grid gap-4">
      <div className="card sticky top-2 z-20 grid gap-3 bg-white/95 backdrop-blur-sm sm:top-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-pill bg-navy px-2.5 py-1 text-xs font-extrabold text-white tabular-nums">
              {safeIdx + 1} de {questions.length}
            </span>
            <span className="text-xs font-semibold text-muted tabular-nums">{answeredCount} respondidas</span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted" aria-live="polite">
              {saveState === "saving" ? (
                <>
                  <CloudUpload className="size-3.5" aria-hidden /> Guardando…
                </>
              ) : saveState === "offline" ? (
                <span className="inline-flex items-center gap-1 text-orange-solid">
                  <CloudOff className="size-3.5" aria-hidden /> Sin conexión: guardado en este dispositivo
                </span>
              ) : saveState === "saved" ? (
                <>
                  <CloudUpload className="size-3.5 text-green-solid" aria-hidden /> Guardado
                </>
              ) : null}
            </span>
          </div>
          {secondsLeft !== null && (
            <div
              role="timer"
              aria-label={`Tiempo restante ${formatCountdown(secondsLeft)}`}
              className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1 text-sm font-black tabular-nums ${
                lowTime ? "border-red-solid/40 bg-red-l text-red-solid" : "border-line-2 bg-cloud text-navy"
              }`}
            >
              <Clock className="size-4" aria-hidden />
              {formatCountdown(secondsLeft)}
            </div>
          )}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
          <div
            className="h-full rounded-full bg-cobalt transition-[width] duration-300"
            style={{ width: `${Math.round((answeredCount / questions.length) * 100)}%` }}
          />
        </div>
        <nav aria-label="Ir a la pregunta" className="flex flex-wrap gap-1.5">
          {questions.map((q, i) => {
            const done = isAnswered(q, answers[q.id]);
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setIndex(i)}
                aria-current={i === safeIdx ? "step" : undefined}
                aria-label={`Pregunta ${i + 1}${done ? " (respondida)" : ""}`}
                className={`grid size-9 place-items-center rounded-control border text-xs font-extrabold tabular-nums ${
                  i === safeIdx
                    ? "border-navy bg-navy text-white"
                    : done
                      ? "border-green-solid/45 bg-green-l text-green-solid"
                      : "border-line-2 bg-white text-muted hover:border-sky-solid hover:text-navy"
                }`}
              >
                {i + 1}
              </button>
            );
          })}
        </nav>
      </div>

      {quiz.settings.examMode && (
        <p className="flex items-start gap-2 rounded-control border border-purple-solid/30 bg-purple-l/40 px-3 py-2 text-xs text-navy">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-purple-solid" aria-hidden />
          Modo examen: tus respuestas se guardan solas. Si sales de esta pestaña, queda registrado para tu docente.
        </p>
      )}

      <article className="card grid gap-5 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Chip tone={current.type === "ESSAY" ? "purple" : "sky"}>{QUESTION_TYPE_LABELS[current.type]}</Chip>
          <div className="flex items-center gap-2">
            {quiz.settings.allowReadAloud && <ReadAloudButton text={speakableText(current)} />}
            <span className="text-xs font-bold text-muted tabular-nums">
              {current.points} {current.points === 1 ? "punto" : "puntos"}
            </span>
          </div>
        </div>

        <QuestionPrompt
          question={current}
          value={answers[current.id]}
          onChange={(next) => updateAnswer(current.id, next)}
          disabled={submitting}
        />

        {current.hasImage && (
          <figure className="overflow-hidden rounded-card border border-line bg-bg-2/60 p-3">
            <button
              type="button"
              onClick={() => setZoom(imgSrc)}
              className="relative mx-auto flex justify-center rounded-control bg-white p-2"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imgSrc}
                alt={current.imageAlt || `Imagen de la pregunta ${safeIdx + 1}`}
                className="max-h-72 w-auto max-w-full rounded object-contain"
              />
              <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-pill bg-navy/85 px-2.5 py-1 text-xs font-bold text-white">
                <Maximize2 className="size-3.5" aria-hidden /> Ampliar
              </span>
            </button>
            {current.imageAlt && <figcaption className="mt-2 text-center text-xs text-muted">{current.imageAlt}</figcaption>}
          </figure>
        )}

        <QuestionInput
          question={current}
          value={answers[current.id] ?? []}
          onChange={(next) => updateAnswer(current.id, next)}
          disabled={submitting}
        />

        {confirmOpen ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-orange-solid/40 bg-orange-l/45 px-4 py-3">
            <p className="flex items-start gap-2 text-sm text-navy">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-orange-solid" aria-hidden />
              {answeredCount < questions.length
                ? `Tienes ${questions.length - answeredCount} sin responder. ¿Enviar de todas formas?`
                : "Respondiste todo. ¿Listo para enviar?"}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                Revisar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submit("manual")}
                className={pillButtonClass({ variant: "navy", size: "sm" })}
              >
                <Send aria-hidden /> {submitting ? "Calificando…" : "Sí, enviar"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              className={pillButtonClass({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft aria-hidden /> Anterior
            </button>
            <div className="flex flex-wrap gap-2">
              {safeIdx < questions.length - 1 && (
                <button
                  type="button"
                  onClick={() => setIndex((i) => Math.min(questions.length - 1, i + 1))}
                  className={pillButtonClass({ variant: "navy", size: "sm" })}
                >
                  Siguiente <ArrowRight aria-hidden />
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  void flush();
                  setConfirmOpen(true);
                }}
                className={pillButtonClass({ variant: safeIdx === questions.length - 1 ? "navy" : "outline", size: "sm" })}
              >
                <Send aria-hidden /> Finalizar
              </button>
            </div>
          </div>
        )}
      </article>

      {zoom && (
        <div className="fixed inset-0 z-60 grid place-items-center bg-navy/75 p-4" onClick={() => setZoom(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Imagen ampliada"
            onClick={(e) => e.stopPropagation()}
            className="card max-h-[92dvh] max-w-4xl overflow-auto bg-white p-3"
          >
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setZoom(null)}
                aria-label="Cerrar imagen"
                className="grid size-10 place-items-center rounded-control text-muted hover:bg-cloud hover:text-navy"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoom} alt="Imagen del ejercicio" className="mx-auto max-h-[80dvh] w-auto max-w-full object-contain" />
          </div>
        </div>
      )}
    </section>
  );
}

/* ===========================================================================
   Portada + resultados
   =========================================================================== */

function AttemptResult({ data, attempt, scale }: { data: StudentQuizData; attempt: StudentAttemptView; scale: SieeScale }) {
  const { quiz, reviewQuestions } = data;
  if (attempt.needsReview) {
    return (
      <section className="card flex items-start gap-3 bg-white">
        <Hourglass className="mt-0.5 size-5 shrink-0 text-purple-solid" aria-hidden />
        <div>
          <h2 className="text-base font-black text-navy">Enviado · pendiente de revisión</h2>
          <p className="mt-1 text-sm text-muted">
            Tu docente está calificando las preguntas abiertas. Cuando termine verás aquí tu nota definitiva
            {quiz.syncToSiga ? " y se subirá sola a tu boletín." : "."}
          </p>
        </div>
      </section>
    );
  }
  const ev = attempt.evaluation;
  const score = attempt.finalScore ?? ev?.sieeScore ?? null;
  const byQ = new Map((ev?.perQuestion ?? []).map((p) => [p.questionId, p]));
  const reviewById = new Map(reviewQuestions.map((q) => [q.id, q]));
  const showList = attempt.showKeys && ev && ev.perQuestion.length > 0;

  return (
    <section aria-label="Resultado" className="grid gap-4">
      <div className="card flex flex-wrap items-center gap-5 bg-white">
        {score !== null && <ScoreRing score={score} percent={ev?.percent ?? 0} />}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold tracking-wider text-sky-solid uppercase">
            Intento #{attempt.attemptNumber}
            {attempt.submittedAt ? ` · ${dateFormat.format(new Date(attempt.submittedAt))}` : ""}
            {attempt.closedReason === "TIME_UP" ? " · cerrado por tiempo" : ""}
          </p>
          <h2 className="mt-0.5 text-xl font-black text-navy">
            {score === null
              ? "Resultado registrado"
              : score >= 4.6
                ? "¡Desempeño sobresaliente!"
                : score >= 4.0
                  ? "¡Muy buen trabajo!"
                  : score >= 3.0
                    ? "Aprobado"
                    : "Sigue practicando, puedes mejorar"}
          </h2>
          {ev && (
            <p className="mt-1 text-sm text-muted">
              {ev.correctCount} de {ev.totalQuestions} correctas · {ev.earnedPoints}/{ev.totalPoints} puntos
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {score !== null && <PerformanceBadge score={score} scale={scale} />}
            {quiz.syncToSiga && (
              <Chip tone="sky">
                <Link2 aria-hidden /> En tu boletín SIGA ({GRADE_POLICY_LABELS[quiz.settings.gradePolicy].toLowerCase()})
              </Chip>
            )}
          </div>
        </div>
      </div>

      {!attempt.showKeys && (
        <p className="rounded-control border border-line bg-cloud/60 px-4 py-3 text-sm text-navy">
          {quiz.settings.reviewMode === "SCORE_ONLY"
            ? "Tu docente configuró este cuestionario para mostrar solo la nota."
            : quiz.dueDate
              ? `Las respuestas correctas se publican después del cierre (${dateFormat.format(new Date(quiz.dueDate))}).`
              : "Las respuestas correctas se publican cuando termines tus intentos."}
        </p>
      )}

      {showList && (
        <ol className="grid gap-3">
          {attempt.questionIds.map((qid, i) => {
            const q = reviewById.get(qid);
            if (!q) return null;
            return (
              <QuestionReview
                key={qid}
                index={i}
                question={q}
                answer={attempt.answers[qid] ?? []}
                result={byQ.get(qid) ?? null}
                manual={attempt.manual[qid] ?? null}
              />
            );
          })}
        </ol>
      )}
    </section>
  );
}

export function QuizPlayer({
  courseAssignmentId,
  data,
  canSubmit,
  isGuardian,
  scale,
}: {
  courseAssignmentId: string;
  data: StudentQuizData;
  canSubmit: boolean;
  isGuardian: boolean;
  scale: SieeScale;
}) {
  const { quiz, completed, accommodation } = data;
  const [startState, startAction, starting] = useActionState(startQuizAttemptAction, INITIAL);
  const [now] = useState(() => Date.parse(data.serverNow));

  useEffect(() => {
    if (startState.status === "error" && startState.message) {
      emitToast({ title: "No se pudo iniciar", description: startState.message, tone: "error" });
    }
  }, [startState]);

  const minutes = effectiveTimeLimit(quiz.timeLimitMinutes, accommodation.extraTimePercent);
  const allowed = quiz.maxAttempts + accommodation.extraAttempts;
  const used = completed.length + (data.active ? 1 : 0);
  const left = Math.max(0, allowed - used);
  const notOpen = quiz.opensAt !== null && now < new Date(quiz.opensAt).getTime();
  const closed = quiz.dueDate !== null && now > new Date(quiz.dueDate).getTime();
  const latest = useMemo(() => completed[0] ?? null, [completed]);

  if (data.active && canSubmit) {
    return (
      <ActiveAttempt
        key={data.active.attempt.id}
        courseAssignmentId={courseAssignmentId}
        data={data}
        attempt={data.active.attempt}
        questions={data.active.questions}
      />
    );
  }

  const facts: Array<{ label: string; value: string }> = [
    { label: "Preguntas", value: String(data.questionCount) },
    {
      label: "Tiempo",
      value: minutes ? `${minutes} min${accommodation.extraTimePercent ? ` (+${accommodation.extraTimePercent}%)` : ""}` : "Sin límite",
    },
    { label: "Intentos", value: `${used}/${allowed}` },
    {
      label: quiz.syncToSiga ? "Nota en SIGA" : "Nota",
      value: data.policyScore !== null ? data.policyScore.toFixed(1) : "—",
    },
  ];

  return (
    <div className="grid gap-6">
      <section aria-label="Resumen del cuestionario" className="card grid gap-5 bg-white">
        <dl className="grid grid-cols-2 divide-line overflow-hidden rounded-control border border-line bg-bg-2/50 sm:grid-cols-4 sm:divide-x">
          {facts.map((f) => (
            <div key={f.label} className="px-4 py-3">
              <dt className="text-[0.7rem] font-bold tracking-wider text-muted uppercase">{f.label}</dt>
              <dd className="mt-1 text-lg font-black text-navy tabular-nums">{f.value}</dd>
            </div>
          ))}
        </dl>

        <ul className="flex flex-wrap gap-2 text-xs">
          {quiz.opensAt && (
            <li>
              <Chip tone="blue">
                <CalendarClock aria-hidden /> Abre {dateFormat.format(new Date(quiz.opensAt))}
              </Chip>
            </li>
          )}
          {quiz.dueDate && (
            <li>
              <Chip tone="orange">
                <CalendarClock aria-hidden /> Cierra {dateFormat.format(new Date(quiz.dueDate))}
              </Chip>
            </li>
          )}
          {quiz.settings.examMode && (
            <li>
              <Chip tone="purple">
                <ShieldCheck aria-hidden /> Modo examen
              </Chip>
            </li>
          )}
          {allowed > 1 && (
            <li>
              <Chip tone="sky">Cuenta: {GRADE_POLICY_LABELS[quiz.settings.gradePolicy].toLowerCase()}</Chip>
            </li>
          )}
        </ul>

        {quiz.instructions && (
          <div className="rounded-control border border-line bg-cloud/50 px-4 py-3 text-sm leading-relaxed whitespace-pre-line text-ink-2">
            {quiz.instructions}
          </div>
        )}

        {isGuardian && (
          <p className="text-sm text-muted">
            Vista de acompañamiento: el estudiante presenta el cuestionario desde su cuenta y aquí ves su resultado.
          </p>
        )}

        {canSubmit && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-xs text-muted">
              <Sparkles className="size-4 text-cobalt" aria-hidden />
              Tus respuestas se guardan solas mientras respondes.
            </p>
            {data.questionCount === 0 ? (
              <Chip tone="orange">El docente aún está cargando las preguntas</Chip>
            ) : notOpen ? (
              <Chip tone="blue">Todavía no está abierto</Chip>
            ) : closed ? (
              <Chip tone="red">Cerrado</Chip>
            ) : left > 0 ? (
              <form action={startAction}>
                <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
                <input type="hidden" name="activityId" value={quiz.id} />
                <button
                  type="submit"
                  disabled={starting}
                  onClick={() => {
                    if (quiz.settings.examMode && document.documentElement.requestFullscreen) {
                      void document.documentElement.requestFullscreen().catch(() => {});
                    }
                  }}
                  className={pillButtonClass({ variant: "navy" })}
                >
                  {used > 0 ? <RotateCcw aria-hidden /> : <Play aria-hidden />}
                  {starting ? "Preparando…" : used > 0 ? `Intentar de nuevo (${left} disp.)` : "Comenzar"}
                </button>
              </form>
            ) : (
              <Chip tone="green">
                <Award aria-hidden /> Intentos completados
              </Chip>
            )}
          </div>
        )}
      </section>

      {latest && <AttemptResult data={data} attempt={latest} scale={scale} />}
    </div>
  );
}

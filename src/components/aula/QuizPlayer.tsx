"use client";

import {
  Award,
  CalendarClock,
  Expand,
  Hourglass,
  Keyboard,
  Link2,
  Play,
  RotateCcw,
  ScanEye,
  ShieldCheck,
  Sparkles,
  Timer,
} from "lucide-react";
import { useActionState, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Chip } from "@/components/ui/Chip";
import { PerformanceBadge } from "@/components/ui/PerformanceBadge";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import type { AulaActionState } from "@/modules/aula/actions";
import { startQuizAttemptAction } from "@/modules/aula/quizzes/actions";
import { effectiveTimeLimit, GRADE_POLICY_LABELS } from "@/modules/aula/quizzes/engine";
import type { StudentAttemptView, StudentQuizData } from "@/modules/aula/quizzes/queries";
import type { QuizStageTheme } from "@/modules/aula/quizzes/stage-theme";
import type { SieeScale } from "@/modules/siga/siee-grades/scale";
import { QuestionReview } from "./quiz/QuestionReview";
import "./quiz/quiz-stage.css";
import { QuizCelebration } from "./quiz/QuizCelebration";
import { exitFullscreen, QuizStage, type StageOutcome } from "./quiz/QuizStage";
import { stableDateTimeFormat } from "@/components/ui/stable-date-format";

const INITIAL: AulaActionState = { status: "idle" };

const noopSubscribe = () => () => {};
/** `true` solo en el navegador (el escenario usa pantalla completa, portal y almacenamiento local). */
function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

const dateFormat = stableDateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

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
            {attempt.closedReason === "TIME_UP"
              ? " · cerrado por tiempo"
              : attempt.closedReason === "FOCUS_LIMIT"
                ? " · enviado por salidas del modo examen"
                : ""}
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
  studentName,
  courseName,
  stage,
  theme,
}: {
  courseAssignmentId: string;
  data: StudentQuizData;
  canSubmit: boolean;
  isGuardian: boolean;
  scale: SieeScale;
  studentName: string;
  courseName: string;
  stage?: string;
  theme?: QuizStageTheme | null;
}) {
  const { quiz, completed, accommodation } = data;
  const [startState, startAction, starting] = useActionState(startQuizAttemptAction, INITIAL);
  const [now] = useState(() => Date.parse(data.serverNow));
  const [outcome, setOutcome] = useState<StageOutcome | null>(null);
  const isClient = useIsClient();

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

  const celebration = outcome && (
    <QuizCelebration
      outcome={outcome}
      stage={stage}
      theme={theme}
      onClose={() => {
        setOutcome(null);
        exitFullscreen();
      }}
    />
  );

  if (data.active && canSubmit && !outcome) {
    return isClient ? (
      <QuizStage
        key={data.active.attempt.id}
        courseAssignmentId={courseAssignmentId}
        data={data}
        attempt={data.active.attempt}
        questions={data.active.questions}
        studentName={studentName}
        courseName={courseName}
        stage={stage}
        theme={theme}
        onFinished={setOutcome}
      />
    ) : (
      <section className="card grid place-items-center gap-2 bg-white py-12 text-center" aria-busy="true">
        <Sparkles className="size-6 animate-pulse text-cobalt" aria-hidden />
        <p className="text-sm font-bold text-navy">Preparando tu cuestionario…</p>
      </section>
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
      {celebration}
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

        {canSubmit && left > 0 && !closed && data.questionCount > 0 && (
          <ul className="quiz-rules" aria-label="Cómo funciona">
            <li>
              <Expand aria-hidden /> Se presenta a pantalla completa, una pregunta por pantalla.
            </li>
            <li>
              <ShieldCheck aria-hidden />
              {quiz.settings.examMode && quiz.settings.maxFocusLosses
                ? `Si sales de la pantalla completa o de la pestaña queda registrado; a las ${quiz.settings.maxFocusLosses} salidas se envía solo.`
                : "Si sales de la pantalla completa o de la pestaña, queda registrado para tu docente."}
            </li>
            <li>
              <Keyboard aria-hidden /> Copiar y pegar están desactivados. Usa las teclas 1 a 4 para elegir y ← → para moverte.
            </li>
            {quiz.settings.lockNavigation && (
              <li>
                <RotateCcw aria-hidden /> No podrás regresar a preguntas anteriores: revisa bien antes de avanzar.
              </li>
            )}
            {quiz.settings.secondsPerQuestion && (
              <li>
                <Timer aria-hidden /> Tienes {quiz.settings.secondsPerQuestion} segundos por pregunta (las abiertas, el
                cuádruple). Al acabarse pasa sola a la siguiente.
              </li>
            )}
            <li>
              <ScanEye aria-hidden /> La pregunta lleva tu nombre y el código del intento: si una foto se comparte, se sabe de
              quién es.
            </li>
          </ul>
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
              <form action={startAction} className="grid w-full justify-items-end gap-3 sm:w-auto">
                <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
                <input type="hidden" name="activityId" value={quiz.id} />
                <label className="quiz-pledge">
                  <input
                    type="checkbox"
                    name="pledge"
                    required
                    onInvalid={(e) => e.currentTarget.setCustomValidity("Marca el compromiso para comenzar.")}
                    onChange={(e) => e.currentTarget.setCustomValidity("")}
                    className="size-5 shrink-0 accent-cobalt"
                  />
                  <span>
                    {stage === "primaria"
                      ? "Prometo responder yo solo, sin ayuda de otras personas, apps ni inteligencia artificial."
                      : "Me comprometo a responder solo, sin ayuda de otras personas, apps ni inteligencia artificial, y sin tomar fotos a las preguntas."}
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={starting}
                  onClick={(e) => {
                    if (!e.currentTarget.form?.checkValidity()) return;
                    // El gesto del clic habilita la pantalla completa (requisito del navegador).
                    if (document.documentElement.requestFullscreen) {
                      void document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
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

"use client";

import {
  ArrowLeft,
  ArrowRight,
  CloudOff,
  CloudUpload,
  Expand,
  Grid2x2,
  ListChecks,
  Maximize2,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { LunitaCharacter, playLunita } from "@/components/brand/LunitaCharacter";
import { emitToast } from "@/components/ui/ToastViewport";
import { saveQuizProgressAction, submitQuizAttemptAction } from "@/modules/aula/quizzes/actions";
import { QUESTION_TYPE_LABELS } from "@/modules/aula/quizzes/engine";
import type { PlayerQuestion, StudentAttemptView, StudentQuizData } from "@/modules/aula/quizzes/queries";
import type { QuizStageTheme } from "@/modules/aula/quizzes/stage-theme";
import { QuestionAudio } from "./QuestionAudio";
import { isAnswered, QuestionInput, QuestionPrompt } from "./QuestionInput";
import { MilestoneBadge, ProgressRocket, QuestionRibbon, StageBackdrop } from "./StageDecor";

const AUTOSAVE_DEBOUNCE_MS = 2500;
const AUTOSAVE_HEARTBEAT_MS = 20_000;
/** Una misma salida dispara varios eventos (blur + visibilidad + pantalla completa). */
const INCIDENT_DEDUPE_MS = 1500;

export type StageOutcome = { tone: "success" | "warning" | "info"; title: string; message: string };

type SaveState = "saved" | "saving" | "offline" | "idle";
type Gate = null | "enter" | "return";

type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => void;
};
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => void };

function fullscreenElement(): Element | null {
  const d = document as FsDocument;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}
function fullscreenSupported(): boolean {
  const d = document as FsDocument;
  return Boolean(d.fullscreenEnabled ?? d.webkitFullscreenEnabled);
}
/**
 * Pide pantalla completa. Algunos navegadores (vistas embebidas, iPhone, políticas
 * del equipo) rechazan o nunca responden la petición: se espera como máximo 1,5 s y,
 * pase lo que pase, el reproductor sigue ocupando toda la ventana.
 */
async function enterFullscreen(): Promise<void> {
  const el = document.documentElement as FsElement;
  try {
    if (el.requestFullscreen) {
      await Promise.race([
        el.requestFullscreen({ navigationUI: "hide" }),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } else {
      el.webkitRequestFullscreen?.();
    }
  } catch {
    /* el navegador lo negó: el reproductor sigue ocupando toda la ventana */
  }
}
export function exitFullscreen(): void {
  const d = document as FsDocument;
  if (!fullscreenElement()) return;
  if (d.exitFullscreen) void d.exitFullscreen().catch(() => {});
  else d.webkitExitFullscreen?.();
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function TimerRing({ secondsLeft, totalSeconds }: { secondsLeft: number; totalSeconds: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;
  const low = secondsLeft <= 60;
  const warn = secondsLeft <= 300;
  return (
    <div
      role="timer"
      aria-label={`Tiempo restante ${formatCountdown(secondsLeft)}`}
      className="quiz-timer"
      data-low={low || undefined}
      data-warn={warn || undefined}
    >
      <svg viewBox="0 0 48 48" className="quiz-timer__ring" aria-hidden>
        <circle cx="24" cy="24" r={r} className="quiz-timer__bg" />
        <circle cx="24" cy="24" r={r} className="quiz-timer__fg" strokeDasharray={c} strokeDashoffset={c - ratio * c} />
      </svg>
      <span className="quiz-timer__text tabular-nums">{formatCountdown(secondsLeft)}</span>
    </div>
  );
}

const isTypingTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Intento en curso a pantalla completa: una pregunta por pantalla, opciones grandes,
 * autoguardado y medidas de integridad (pantalla completa obligatoria, registro de
 * salidas, copiar/pegar bloqueado, marca de agua). La clave nunca llega al navegador.
 */
export function QuizStage({
  courseAssignmentId,
  data,
  attempt,
  questions,
  studentName,
  courseName,
  stage,
  theme,
  onFinished,
}: {
  courseAssignmentId: string;
  data: StudentQuizData;
  attempt: StudentAttemptView;
  questions: PlayerQuestion[];
  studentName: string;
  courseName: string;
  stage?: string;
  theme?: QuizStageTheme | null;
  onFinished: (outcome: StageOutcome) => void;
}) {
  const router = useRouter();
  const { quiz } = data;
  const { examMode, lockNavigation, maxFocusLosses } = quiz.settings;
  const focusLimit = examMode ? maxFocusLosses : null;
  const storageKey = `lunita:quiz:${attempt.id}`;
  const posKey = `${storageKey}:pos`;
  const promptId = useId();
  const titleId = useId();

  const [answers, setAnswers] = useState<Record<string, string[]>>(() => {
    const server = attempt.answers;
    try {
      const local = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as Record<string, string[]> | null;
      // Respaldo local (p. ej. se cayó el internet): se usa si tiene más avance que el servidor.
      if (local && Object.keys(local).length > Object.keys(server).length) return local;
    } catch {
      /* respaldo ilegible: se ignora */
    }
    return server;
  });
  const [index, setIndex] = useState(() => {
    const saved = Number(window.localStorage.getItem(posKey) ?? "0");
    return Number.isInteger(saved) && saved >= 0 ? Math.min(saved, questions.length - 1) : 0;
  });
  const [view, setView] = useState<"question" | "review">("question");
  const [mapOpen, setMapOpen] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [gate, setGate] = useState<Gate>(() => (fullscreenSupported() && !fullscreenElement() ? "enter" : null));
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [incidents, setIncidents] = useState(0);
  const [announce, setAnnounce] = useState("");
  const [milestone, setMilestone] = useState<string | null>(null);
  const milestoneTimer = useRef<number | null>(null);
  const firstName = studentName.split(/\s+/)[0] ?? studentName;
  useEffect(
    () => () => {
      if (milestoneTimer.current) window.clearTimeout(milestoneTimer.current);
    },
    [],
  );
  const [submitting, startSubmit] = useTransition();
  const [clockOffset] = useState(() => Date.parse(data.serverNow) - Date.now());
  const deadlineMs = attempt.deadlineAt ? new Date(attempt.deadlineAt).getTime() : null;
  const totalSeconds = deadlineMs ? Math.max(1, Math.round((deadlineMs - new Date(attempt.startedAt).getTime()) / 1000)) : 0;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(() =>
    deadlineMs ? Math.max(0, Math.ceil((deadlineMs - (Date.now() + clockOffset)) / 1000)) : null,
  );

  const answersRef = useRef(answers);
  const dirtyRef = useRef(false);
  const focusLossRef = useRef(0);
  const blockedRef = useRef(0);
  const submittedRef = useRef(false);
  const debounceRef = useRef<number | null>(null);
  const lastIncidentRef = useRef(0);
  const lastBlockedToastRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);

  const finish = useCallback(
    (outcome: StageOutcome) => {
      submittedRef.current = true;
      try {
        window.localStorage.removeItem(storageKey);
        window.localStorage.removeItem(posKey);
      } catch {
        /* sin almacenamiento local */
      }
      onFinished(outcome);
      router.refresh();
    },
    [onFinished, posKey, router, storageKey],
  );

  const submit = useCallback(
    (reason: "manual" | "time") => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      startSubmit(async () => {
        const res = await submitQuizAttemptAction({
          courseAssignmentId,
          activityId: quiz.id,
          attemptId: attempt.id,
          answersByQuestion: answersRef.current,
          focusLossDelta: Math.min(50, focusLossRef.current),
          blockedDelta: Math.min(200, blockedRef.current),
        });
        if (res.status === "success") {
          finish({
            tone: "success",
            title: reason === "time" ? "¡Se acabó el tiempo!" : "¡Cuestionario enviado!",
            message: res.message ?? "",
          });
        } else {
          submittedRef.current = false;
          emitToast({ title: "No pudimos enviar", description: res.message ?? "Intenta de nuevo.", tone: "error" });
        }
      });
    },
    [attempt.id, courseAssignmentId, finish, quiz.id],
  );

  const flush = useCallback(async () => {
    if (submittedRef.current) return;
    if (!dirtyRef.current && focusLossRef.current === 0 && blockedRef.current === 0) return;
    dirtyRef.current = false;
    const delta = Math.min(50, focusLossRef.current);
    const blocked = Math.min(200, blockedRef.current);
    focusLossRef.current -= delta;
    blockedRef.current -= blocked;
    setSaveState("saving");
    try {
      const res = await saveQuizProgressAction({
        courseAssignmentId,
        attemptId: attempt.id,
        answersByQuestion: answersRef.current,
        focusLossDelta: delta,
        blockedDelta: blocked,
      });
      if (res.status === "saved") setSaveState("saved");
      else if (res.status === "closed") {
        if (res.reason === "time") submit("time");
        else finish({ tone: res.reason === "integrity" ? "warning" : "info", title: res.reason === "integrity" ? "Examen enviado automáticamente" : "Intento cerrado", message: res.message });
      } else {
        dirtyRef.current = true;
        setSaveState("offline");
      }
    } catch {
      // Sin conexión: queda el respaldo local y se reintenta en el siguiente latido.
      dirtyRef.current = true;
      focusLossRef.current += delta;
      blockedRef.current += blocked;
      setSaveState("offline");
    }
  }, [attempt.id, courseAssignmentId, finish, submit]);

  /** Hitos motivadores (mitad y todo respondido). Nunca dicen si la respuesta es correcta. */
  function celebrateProgress(before: number, after: number) {
    const total = questions.length;
    const half = Math.ceil(total / 2);
    let text: string | null = null;
    if (after === total && before < total) text = `¡Respondiste todo, ${firstName}! Revisa y envía.`;
    else if (total >= 4 && before < half && after >= half) text = "¡Vas por la mitad! Sigue así.";
    if (stage === "primaria" && after > before) playLunita(text ? "party" : "hop");
    if (!text) return;
    setMilestone(text);
    if (milestoneTimer.current) window.clearTimeout(milestoneTimer.current);
    milestoneTimer.current = window.setTimeout(() => {
      setMilestone(null);
      if (stage === "primaria") playLunita("idle");
    }, 3200);
  }

  function updateAnswer(questionId: string, next: string[]) {
    const prevAnswers = answersRef.current;
    const before = questions.filter((q) => isAnswered(q, prevAnswers[q.id])).length;
    const after = questions.filter((q) => isAnswered(q, q.id === questionId ? next : prevAnswers[q.id])).length;
    celebrateProgress(before, after);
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

  // Registro de salidas (pestaña, ventana o pantalla completa): se envía de inmediato
  // para que el servidor aplique el límite del modo examen.
  const registerIncident = useCallback(() => {
    if (submittedRef.current) return;
    const now = Date.now();
    if (now - lastIncidentRef.current < INCIDENT_DEDUPE_MS) return;
    lastIncidentRef.current = now;
    focusLossRef.current += 1;
    setIncidents((n) => n + 1);
    void flush();
  }, [flush]);

  const registerBlocked = useCallback(
    (what: string) => {
      if (submittedRef.current) return;
      blockedRef.current += 1;
      const now = Date.now();
      if (now - lastBlockedToastRef.current > 4000) {
        lastBlockedToastRef.current = now;
        emitToast({ title: `${what} está desactivado`, description: "Durante el cuestionario solo cuentan tus propias respuestas.", tone: "info" });
      }
    },
    [],
  );

  // Pantalla completa, salidas, copiar/pegar e impresión.
  useEffect(() => {
    const onFullscreen = () => {
      if (submittedRef.current) return;
      if (!fullscreenElement() && fullscreenSupported()) {
        registerIncident();
        setGate("return");
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") registerIncident();
    };
    const onBlur = () => registerIncident();
    const block = (what: string) => (e: Event) => {
      if (e.type === "paste" || e.type === "copy" || e.type === "cut" || e.type === "contextmenu" || e.type === "dragstart" || e.type === "drop") {
        e.preventDefault();
      }
      registerBlocked(what);
    };
    const onCopy = block("Copiar");
    const onCut = block("Cortar");
    const onPaste = block("Pegar");
    const onMenu = block("El menú contextual");
    const onDrag = block("Arrastrar texto");
    const onPrint = () => registerBlocked("Imprimir");
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && ["p", "s", "u"].includes(key)) {
        e.preventDefault();
        registerBlocked(key === "p" ? "Imprimir" : key === "s" ? "Guardar la página" : "Ver el código");
      }
      // Atajos de captura (macOS ⌘⇧3/4/5, Windows ⊞⇧S) cuando el sistema los deja pasar.
      if (e.shiftKey && (e.metaKey || e.ctrlKey) && ["3", "4", "5", "s"].includes(key)) {
        registerBlocked("La captura de pantalla");
      }
    };
    // Texto que no se escribió a mano: pegar, soltar o insertar desde otra app (p. ej. la respuesta de una IA).
    const onBeforeInput = (e: InputEvent) => {
      if (/^insertFrom(Paste|PasteAsQuotation|Drop|Yank)$/.test(e.inputType)) {
        e.preventDefault();
        registerBlocked("Pegar texto de otra app");
      }
    };
    // La tecla Imprimir pantalla solo se puede detectar al soltarla (no bloquear).
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen") registerBlocked("La captura de pantalla");
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (submittedRef.current) return;
      void flush();
      e.preventDefault();
    };

    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("webkitfullscreenchange", onFullscreen);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    document.addEventListener("contextmenu", onMenu);
    document.addEventListener("dragstart", onDrag);
    document.addEventListener("drop", onDrag);
    window.addEventListener("beforeprint", onPrint);
    document.addEventListener("keydown", onKey);
    document.addEventListener("beforeinput", onBeforeInput, true);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      document.removeEventListener("webkitfullscreenchange", onFullscreen);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("contextmenu", onMenu);
      document.removeEventListener("dragstart", onDrag);
      document.removeEventListener("drop", onDrag);
      window.removeEventListener("beforeprint", onPrint);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("beforeinput", onBeforeInput, true);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [flush, registerBlocked, registerIncident]);

  // Latido de autoguardado y reintento al volver la conexión.
  useEffect(() => {
    const heartbeat = window.setInterval(() => void flush(), AUTOSAVE_HEARTBEAT_MS);
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener("online", onOnline);
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [flush]);

  // Bloquea el desplazamiento de la página de fondo mientras el escenario está abierto.
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = prev;
    };
  }, []);

  // Temporizador con reloj del servidor; avisos a lectores de pantalla a los 5 y 1 minutos.
  useEffect(() => {
    if (!deadlineMs) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadlineMs - (Date.now() + clockOffset)) / 1000));
      setSecondsLeft(left);
      if (left === 300) setAnnounce("Quedan 5 minutos.");
      if (left === 60) setAnnounce("Queda 1 minuto.");
      if (left === 0) submit("time");
    };
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [deadlineMs, clockOffset, submit]);

  const safeIdx = Math.min(index, questions.length - 1);
  const current = questions[safeIdx]!;
  const answeredCount = questions.filter((q) => isAnswered(q, answers[q.id])).length;
  const isLast = safeIdx === questions.length - 1;

  // Tiempo por pregunta (anti fotos e IA): las abiertas tienen el cuádruple. Al llegar a 0 pasa sola.
  const perQuestion = quiz.settings.secondsPerQuestion;
  const questionTotal = perQuestion ? (current.type === "ESSAY" ? perQuestion * 4 : perQuestion) : null;
  const [questionLeft, setQuestionLeft] = useState<number | null>(null);
  const timerActive = questionTotal !== null && view === "question" && gate !== "enter";
  useEffect(() => {
    if (!timerActive || questionTotal === null) return;
    const key = `${storageKey}:qd:${current.id}`;
    let deadline = 0;
    try {
      deadline = Number(window.localStorage.getItem(key) ?? "0");
    } catch {
      /* sin almacenamiento local */
    }
    if (!deadline) {
      deadline = Date.now() + questionTotal * 1000;
      try {
        window.localStorage.setItem(key, String(deadline));
      } catch {
        /* sin almacenamiento local */
      }
    }
    let warned = false;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setQuestionLeft(left);
      if (left <= 10 && left > 0 && !warned) {
        warned = true;
        setAnnounce(`Quedan ${left} segundos para esta pregunta.`);
      }
      if (left === 0) {
        window.clearInterval(t);
        if (safeIdx < questions.length - 1) {
          setAnnounce("Se acabó el tiempo de la pregunta. Pasaste a la siguiente.");
          setIndex(safeIdx + 1);
        } else {
          setView("review");
        }
      }
    };
    const t = window.setInterval(tick, 250);
    const first = window.setTimeout(tick, 0);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(first);
    };
  }, [timerActive, questionTotal, current.id, safeIdx, questions.length, storageKey]);

  // Al cambiar de pregunta: foco al enunciado (lectores de pantalla) y posición guardada.
  useEffect(() => {
    try {
      window.localStorage.setItem(posKey, String(safeIdx));
    } catch {
      /* sin almacenamiento local */
    }
    if (view !== "question") return;
    bodyRef.current?.scrollTo({ top: 0 });
    document.getElementById(promptId)?.focus({ preventScroll: true });
  }, [safeIdx, view, posKey, promptId]);

  const go = useCallback(
    (to: number) => {
      if (lockNavigation && to < safeIdx) return;
      setIndex(Math.max(0, Math.min(questions.length - 1, to)));
      setView("question");
      setMapOpen(false);
    },
    [lockNavigation, questions.length, safeIdx],
  );

  function openReview() {
    void flush();
    setMapOpen(false);
    setView("review");
  }

  // Atajos: 1–9 eligen opción, ← → cambian de pregunta (no mientras se escribe).
  function onStageKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape" && (zoom || mapOpen)) {
      e.preventDefault();
      setZoom(null);
      setMapOpen(false);
      return;
    }
    if (gate || zoom || view !== "question" || isTypingTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (/^[1-9]$/.test(e.key)) {
      const tile = bodyRef.current?.querySelectorAll<HTMLButtonElement>(".quiz-tile")[Number(e.key) - 1];
      if (tile && !tile.disabled) {
        e.preventDefault();
        tile.click();
        tile.focus();
      }
    } else if (e.key === "ArrowRight" && !isLast) {
      e.preventDefault();
      go(safeIdx + 1);
    } else if (e.key === "ArrowLeft" && !lockNavigation && safeIdx > 0) {
      e.preventDefault();
      go(safeIdx - 1);
    }
  }

  const imgSrc = `/api/aula/archivos?tipo=quiz-imagen&id=${current.id}`;
  const audioSrc = `/api/aula/archivos?tipo=quiz-audio&id=${current.id}`;
  const choice = current.type === "SINGLE_CHOICE" || current.type === "MULTI_CHOICE" || current.type === "TRUE_FALSE";
  const attemptCode = attempt.id.slice(0, 8).toUpperCase();
  const today = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" }).format(new Date());
  const remainingExits = focusLimit ? Math.max(0, focusLimit - incidents) : null;

  return createPortal(
    <div
      className="quiz-stage"
      data-stage={stage}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={onStageKeyDown}
    >
      <StageBackdrop motif={theme?.motif ?? "early"} />
      <div className="quiz-stage__watermark" aria-hidden>
        {Array.from({ length: 18 }, (_, i) => (
          <span key={i}>
            {studentName} · {today}
          </span>
        ))}
      </div>

      <header className="quiz-stage__bar">
        <div className="flex min-w-0 items-center gap-3">
          <span className="quiz-stage__brand" aria-hidden>
            <span className="quiz-stage__lunita">
              <LunitaCharacter size={40} intro={false} track={false} decorative compact />
            </span>
            {theme?.emblemSrc && (
              <span className="quiz-stage__emblem quiz-hide-sm">
                {/* eslint-disable-next-line @next/next/no-img-element -- emblema público, decorativo */}
                <img src={theme.emblemSrc} alt="" width={34} height={34} draggable={false} />
              </span>
            )}
          </span>
          <span className="quiz-stage__counter tabular-nums" aria-hidden>
            {view === "review" ? <ListChecks className="size-5" /> : `${safeIdx + 1}/${questions.length}`}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[0.7rem] font-bold tracking-wider text-white/75 uppercase">{courseName}</p>
            <h1 id={titleId} className="truncate text-sm font-black text-white sm:text-base">
              {quiz.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <span className="quiz-stage__save" aria-live="polite">
            {saveState === "saving" ? (
              <>
                <CloudUpload className="size-4" aria-hidden /> <span className="max-sm:sr-only">Guardando…</span>
              </>
            ) : saveState === "offline" ? (
              <>
                <CloudOff className="size-4" aria-hidden /> <span className="max-sm:sr-only">Sin conexión: guardado aquí</span>
              </>
            ) : saveState === "saved" ? (
              <>
                <CloudUpload className="size-4" aria-hidden /> <span className="max-sm:sr-only">Guardado</span>
              </>
            ) : null}
          </span>
          {secondsLeft !== null && <TimerRing secondsLeft={secondsLeft} totalSeconds={totalSeconds} />}
          {!lockNavigation && (
            <button
              type="button"
              onClick={() => setMapOpen((o) => !o)}
              aria-expanded={mapOpen}
              aria-controls={`${titleId}-map`}
              className="quiz-icon-btn"
              aria-label="Ver todas las preguntas"
            >
              <Grid2x2 className="size-5" aria-hidden />
            </button>
          )}
          {fullscreenSupported() && (
            <button type="button" onClick={() => void enterFullscreen()} className="quiz-icon-btn quiz-hide-sm" aria-label="Pantalla completa">
              <Expand className="size-5" aria-hidden />
            </button>
          )}
          <button type="button" onClick={openReview} disabled={submitting} className="quiz-finish-btn">
            <Send className="size-4" aria-hidden /> <span className="max-sm:sr-only">Finalizar</span>
          </button>
        </div>
      </header>

      <div className="quiz-stage__progress" aria-hidden>
        {questions.map((q, i) => (
          <span
            key={q.id}
            data-done={isAnswered(q, answers[q.id]) || undefined}
            data-current={(i === safeIdx && view === "question") || undefined}
          />
        ))}
        <ProgressRocket position={view === "review" ? 1 : (safeIdx + 0.5) / questions.length} />
      </div>

      {mapOpen && !lockNavigation && (
        <nav id={`${titleId}-map`} aria-label="Ir a la pregunta" className="quiz-stage__map">
          {questions.map((q, i) => {
            const done = isAnswered(q, answers[q.id]);
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => go(i)}
                aria-current={i === safeIdx ? "step" : undefined}
                aria-label={`Pregunta ${i + 1}${done ? " (respondida)" : " (sin responder)"}`}
                data-done={done || undefined}
                className="quiz-map-btn tabular-nums"
              >
                {i + 1}
              </button>
            );
          })}
        </nav>
      )}

      <div ref={bodyRef} className="quiz-stage__body">
        {view === "question" ? (
          <div key={current.id} className="quiz-stage__question quiz-enter">
            <article className="quiz-stage__card">
              <QuestionRibbon motif={theme?.motif ?? "early"} />
              {timerActive && questionLeft !== null && (
                <div
                  className="quiz-qtimer"
                  data-low={questionLeft <= 10 || undefined}
                  style={{ "--p": questionLeft / (questionTotal ?? 1) } as React.CSSProperties}
                >
                  <span className="quiz-qtimer__bar" aria-hidden />
                  <span className="quiz-qtimer__text tabular-nums">
                    <span className="sr-only">Tiempo para esta pregunta: </span>
                    {questionLeft} s
                  </span>
                </div>
              )}
              <div className="quiz-card-mark" aria-hidden>
                {Array.from({ length: 8 }, (_, i) => (
                  <span key={i}>
                    {studentName} · {attemptCode}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="quiz-type-chip">{QUESTION_TYPE_LABELS[current.type]}</span>
                <span className="text-xs font-bold text-muted tabular-nums">
                  {current.points} {current.points === 1 ? "punto" : "puntos"}
                </span>
              </div>

              <div className={current.hasImage ? "quiz-stage__media-grid" : "grid gap-4"}>
                <div className="grid content-start gap-4">
                  <QuestionPrompt
                    id={promptId}
                    question={current}
                    value={answers[current.id]}
                    onChange={(next) => updateAnswer(current.id, next)}
                    disabled={submitting}
                    className="quiz-prompt"
                  />
                  {current.hasAudio && (
                    <QuestionAudio
                      key={current.id}
                      src={audioSrc}
                      maxPlays={current.audioMaxPlays}
                      storageKey={`${storageKey}:audio:${current.id}`}
                      disabled={submitting}
                    />
                  )}
                </div>
                {current.hasImage && (
                  <figure className="quiz-figure">
                    <button type="button" onClick={() => setZoom(imgSrc)} className="quiz-figure__btn">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imgSrc}
                        alt={current.imageAlt || `Imagen de la pregunta ${safeIdx + 1}`}
                        draggable={false}
                        decoding="async"
                        className="max-h-[38dvh] w-auto max-w-full rounded-control object-contain"
                      />
                      <span className="quiz-figure__zoom">
                        <Maximize2 className="size-3.5" aria-hidden /> Ampliar
                      </span>
                    </button>
                    {current.imageAlt && <figcaption className="mt-2 text-center text-xs text-muted">{current.imageAlt}</figcaption>}
                  </figure>
                )}
              </div>
            </article>

            <div className={choice ? "quiz-stage__answers" : "quiz-stage__answers quiz-stage__answers--panel"}>
              <QuestionInput
                question={current}
                value={answers[current.id] ?? []}
                onChange={(next) => updateAnswer(current.id, next)}
                disabled={submitting}
              />
            </div>
          </div>
        ) : (
          <section aria-labelledby={`${titleId}-review`} className="quiz-stage__review quiz-enter">
            <h2 id={`${titleId}-review`} className="text-step-2 font-black text-white">
              {answeredCount === questions.length ? "¡Respondiste todo!" : "Revisa antes de enviar"}
            </h2>
            <p className="text-white/85">
              {answeredCount} de {questions.length} respondidas
              {answeredCount < questions.length ? ` · ${questions.length - answeredCount} sin responder` : ""}.
              {lockNavigation ? " Este cuestionario no permite regresar a preguntas anteriores." : ""}
            </p>
            {!lockNavigation && (
              <ol className="quiz-review-grid">
                {questions.map((q, i) => {
                  const done = isAnswered(q, answers[q.id]);
                  return (
                    <li key={q.id}>
                      <button type="button" onClick={() => go(i)} data-done={done || undefined} className="quiz-review-item">
                        <span className="quiz-review-item__num tabular-nums">{i + 1}</span>
                        <span className="text-left text-sm font-bold">{done ? "Respondida" : "Sin responder"}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            <div className="flex flex-wrap gap-3">
              {(!lockNavigation || !isLast) && (
                <button type="button" onClick={() => setView("question")} className="quiz-nav-btn">
                  <ArrowLeft className="size-5" aria-hidden /> Seguir respondiendo
                </button>
              )}
              <button type="button" disabled={submitting} onClick={() => submit("manual")} className="quiz-nav-btn quiz-nav-btn--primary">
                <Send className="size-5" aria-hidden /> {submitting ? "Calificando…" : "Enviar respuestas"}
              </button>
            </div>
          </section>
        )}
      </div>

      {view === "question" && (
        <footer className="quiz-stage__foot">
          {lockNavigation ? (
            <span className="quiz-stage__note">
              <ShieldCheck className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:hidden">Sin regreso a preguntas anteriores</span>
              <span className="sm:hidden">Sin regreso</span>
            </span>
          ) : (
            <button type="button" disabled={safeIdx === 0} onClick={() => go(safeIdx - 1)} className="quiz-nav-btn">
              <ArrowLeft className="size-5" aria-hidden /> <span className="max-sm:sr-only">Anterior</span>
            </button>
          )}
          {examMode && (
            <span className="quiz-stage__note quiz-hide-md">
              <ShieldAlert className="size-4" aria-hidden />
              Modo examen{remainingExits !== null ? ` · salidas permitidas: ${remainingExits}` : ""}
            </span>
          )}
          {isLast ? (
            <button type="button" onClick={openReview} className="quiz-nav-btn quiz-nav-btn--primary">
              Revisar y enviar <ListChecks className="size-5" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => go(safeIdx + 1)}
              className="quiz-nav-btn quiz-nav-btn--primary"
              data-pulse={isAnswered(current, answers[current.id]) || undefined}
            >
              Siguiente <ArrowRight className="size-5" aria-hidden />
            </button>
          )}
        </footer>
      )}

      <p className="sr-only" aria-live="assertive">
        {announce}
      </p>

      {milestone && <MilestoneBadge key={milestone} text={milestone} />}

      {stage === "primaria" && (
        <div className="quiz-mascot" aria-hidden>
          <LunitaCharacter size={84} intro={false} track={false} decorative listen />
        </div>
      )}

      {gate && (
        <div className="quiz-gate" role="alertdialog" aria-modal="true" aria-labelledby={`${titleId}-gate`} aria-describedby={`${titleId}-gate-d`}>
          <div className="quiz-gate__card">
            <span className="quiz-gate__icon" aria-hidden>
              {gate === "enter" ? <Expand className="size-8" /> : <ShieldAlert className="size-8" />}
            </span>
            <h2 id={`${titleId}-gate`} className="text-step-2 font-black text-navy">
              {gate === "enter" ? "El cuestionario es a pantalla completa" : "Saliste de la pantalla completa"}
            </h2>
            <p id={`${titleId}-gate-d`} className="text-sm text-ink-2">
              {gate === "enter"
                ? "Tus respuestas están guardadas. Entra a pantalla completa para continuar."
                : focusLimit
                  ? `Quedó registrado para tu docente. Te quedan ${remainingExits} salida(s); al agotarlas el examen se envía solo.`
                  : "Quedó registrado para tu docente. Vuelve para seguir respondiendo."}
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => {
                void enterFullscreen().then(() => setGate(null));
              }}
              className="quiz-nav-btn quiz-nav-btn--primary w-full justify-center"
            >
              <Expand className="size-5" aria-hidden /> {gate === "enter" ? "Continuar en pantalla completa" : "Volver al cuestionario"}
            </button>
          </div>
        </div>
      )}

      {zoom && (
        <div className="quiz-zoom" onClick={() => setZoom(null)}>
          <div role="dialog" aria-modal="true" aria-label="Imagen ampliada" onClick={(e) => e.stopPropagation()} className="quiz-zoom__card">
            <button type="button" autoFocus onClick={() => setZoom(null)} aria-label="Cerrar imagen" className="quiz-zoom__close">
              <X className="size-5" aria-hidden />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoom} alt="Imagen del ejercicio ampliada" draggable={false} className="mx-auto max-h-[86dvh] w-auto max-w-full object-contain" />
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

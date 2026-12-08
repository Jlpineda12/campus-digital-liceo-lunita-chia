"use client";

import { CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { createPortal } from "react-dom";
import { LunitaCharacter } from "@/components/brand/LunitaCharacter";
import type { QuizStageTheme } from "@/modules/aula/quizzes/stage-theme";
import type { StageOutcome } from "./QuizStage";
import { StageBackdrop } from "./StageDecor";

const CONFETTI = Array.from({ length: 28 }, (_, i) => i);

/** Pantalla de cierre tras enviar el intento (confeti solo si no se reduce el movimiento). */
export function QuizCelebration({
  outcome,
  stage,
  theme,
  onClose,
}: {
  outcome: StageOutcome;
  stage?: string;
  theme?: QuizStageTheme | null;
  onClose: () => void;
}) {
  const Icon = outcome.tone === "success" ? CheckCircle2 : outcome.tone === "warning" ? ShieldAlert : Info;
  const success = outcome.tone === "success";
  return createPortal(
    <div
      className="quiz-stage quiz-celebration"
      data-stage={stage}
      data-tone={outcome.tone}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="quiz-celebration-title"
      aria-describedby="quiz-celebration-desc"
    >
      <StageBackdrop motif={theme?.motif ?? "early"} />
      {success && (
        <div className="quiz-confetti" aria-hidden>
          {CONFETTI.map((i) => (
            <i key={i} style={{ "--i": i } as React.CSSProperties} />
          ))}
        </div>
      )}
      <div className="quiz-celebration__card quiz-enter">
        {success && stage === "primaria" ? (
          <div className="quiz-celebration__mascot" aria-hidden>
            <LunitaCharacter size={132} intro={false} track={false} decorative />
          </div>
        ) : success && theme?.emblemSrc ? (
          <span className="quiz-celebration__emblem" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element -- emblema público, decorativo */}
            <img src={theme.emblemSrc} alt="" width={96} height={96} draggable={false} />
            <Icon className="quiz-celebration__badge size-7" />
          </span>
        ) : (
          <span className="quiz-celebration__icon" aria-hidden>
            <Icon className="size-10" />
          </span>
        )}
        <h2 id="quiz-celebration-title" className="text-step-3 font-black text-navy">
          {outcome.title}
        </h2>
        <p id="quiz-celebration-desc" className="text-base text-ink-2">
          {outcome.message}
        </p>
        <button type="button" autoFocus onClick={onClose} className="quiz-nav-btn quiz-nav-btn--primary w-full justify-center">
          Ver mi resultado
        </button>
      </div>
    </div>,
    document.body,
  );
}

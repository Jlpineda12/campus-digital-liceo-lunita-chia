"use client";

import { ArrowDown, ArrowUp, Check, X } from "lucide-react";
import { useId } from "react";
import { countWords, splitFillBlankPrompt } from "@/modules/aula/quizzes/engine";
import { mathToPlain } from "@/modules/aula/quizzes/math";
import type { PlayerQuestion } from "@/modules/aula/quizzes/queries";
import { MathText } from "./MathText";
import "./quiz-stage.css";

export const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

/** Propiedades comunes para que el navegador no sugiera ni corrija respuestas. */
const NO_ASSIST = {
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "off",
  spellCheck: false,
  "data-gramm": "false",
} as const;

/** ¿La respuesta cuenta como contestada? (para el progreso y el aviso antes de enviar) */
export function isAnswered(q: PlayerQuestion, value: readonly string[] | undefined): boolean {
  const v = value ?? [];
  if (q.type === "MATCHING") return v.length >= q.shape.options.length && q.shape.options.length > 0;
  if (q.type === "FILL_BLANK") return v.filter((x) => x.trim()).length >= q.shape.blanks;
  return v.some((x) => x.trim().length > 0);
}

/** Figura geométrica de cada opción (color + forma: no depende solo del color). */
export function OptionShape({ index, className = "size-6" }: { index: number; className?: string }) {
  const common = { viewBox: "0 0 24 24", className, "aria-hidden": true as const, fill: "currentColor" };
  switch (index % 6) {
    case 0:
      return (
        <svg {...common}>
          <path d="M12 3 22 20H2L12 3Z" />
        </svg>
      );
    case 1:
      return (
        <svg {...common}>
          <path d="M12 2 22 12 12 22 2 12 12 2Z" />
        </svg>
      );
    case 2:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
        </svg>
      );
    case 3:
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="2" />
        </svg>
      );
    case 4:
      return (
        <svg {...common}>
          <path d="m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6L12 2Z" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M7 3h10l5 9-5 9H7l-5-9 5-9Z" />
        </svg>
      );
  }
}

const TRUE_RE = /^(verdadero|true|v|s[ií]|yes|correcto)$/i;

/** Enunciado con espacios en blanco (completar) o texto normal, con fórmulas. */
export function QuestionPrompt({
  question,
  value,
  onChange,
  disabled,
  id,
  className = "text-lg leading-snug font-bold text-navy",
}: {
  question: PlayerQuestion;
  value?: readonly string[];
  onChange?: (next: string[]) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  if (question.type !== "FILL_BLANK") {
    return (
      <h2 id={id} tabIndex={-1} className={`whitespace-pre-line outline-none ${className}`}>
        <MathText text={question.prompt} />
      </h2>
    );
  }
  const parts = splitFillBlankPrompt(question.prompt);
  const current = [...(value ?? [])];
  return (
    <p id={id} tabIndex={-1} className={`leading-[2.4] outline-none ${className}`}>
      {parts.map((p, i) =>
        p.kind === "text" ? (
          <span key={i} className="whitespace-pre-line">
            <MathText text={p.value} />
          </span>
        ) : onChange ? (
          <input
            key={i}
            type="text"
            aria-label={`Espacio ${p.index + 1}`}
            value={current[p.index] ?? ""}
            disabled={disabled}
            {...NO_ASSIST}
            maxLength={120}
            onChange={(e) => {
              const next = Array.from({ length: question.shape.blanks }, (_, k) => current[k] ?? "");
              next[p.index] = e.target.value;
              onChange(next);
            }}
            className="quiz-blank"
          />
        ) : (
          <span key={i} className="mx-1 inline-block min-w-16 border-b-2 border-navy/40 px-1 text-center text-muted">
            {current[p.index] || "____"}
          </span>
        ),
      )}
    </p>
  );
}

/** Controles de respuesta para cada tipo de pregunta (táctiles, grandes y accesibles con teclado). */
export function QuestionInput({
  question,
  value,
  onChange,
  disabled = false,
}: {
  question: PlayerQuestion;
  value: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const { shape } = question;

  switch (question.type) {
    case "SINGLE_CHOICE":
    case "TRUE_FALSE":
    case "MULTI_CHOICE": {
      const multi = question.type === "MULTI_CHOICE";
      const tf = question.type === "TRUE_FALSE";
      const anySelected = value.length > 0;
      return (
        <div className="grid gap-2">
          {multi && <p className="quiz-hint">Puedes marcar varias opciones.</p>}
          <div
            className="quiz-tiles"
            data-count={shape.options.length}
            data-tf={tf || undefined}
            data-has-selection={anySelected || undefined}
            role="group"
            aria-label={multi ? "Opciones (puedes marcar varias)" : "Opciones de respuesta"}
          >
            {shape.options.map((opt, idx) => {
              const selected = value.includes(opt.id);
              const positive = tf && TRUE_RE.test(opt.label.trim());
              const tone = tf ? (positive ? 1 : 0) : idx % 6;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  aria-keyshortcuts={idx < 9 ? String(idx + 1) : undefined}
                  data-tone={tone}
                  data-selected={selected || undefined}
                  onClick={() => {
                    onChange(multi ? (selected ? value.filter((v) => v !== opt.id) : [...value, opt.id]) : [opt.id]);
                    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(12);
                  }}
                  className="quiz-tile"
                >
                  <span className="quiz-tile__shape">
                    {tf ? (
                      positive ? (
                        <Check className="size-7" strokeWidth={3.2} aria-hidden />
                      ) : (
                        <X className="size-7" strokeWidth={3.2} aria-hidden />
                      )
                    ) : (
                      <OptionShape index={idx} />
                    )}
                  </span>
                  <span className="sr-only">{`Opción ${OPTION_LETTERS[idx] ?? idx + 1}: `}</span>
                  <span className="quiz-tile__label">
                    <MathText text={opt.label} />
                  </span>
                  {idx < 9 && (
                    <kbd className="quiz-tile__key" aria-hidden>
                      {idx + 1}
                    </kbd>
                  )}
                  <span className="quiz-tile__check" aria-hidden>
                    <Check className="size-5" strokeWidth={3.2} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    case "MATCHING": {
      const map = new Map(value.map((pair) => pair.split(":") as [string, string]));
      const set = (leftId: string, rightId: string) => {
        const next = new Map(map);
        if (rightId) next.set(leftId, rightId);
        else next.delete(leftId);
        onChange([...next].map(([l, r]) => `${l}:${r}`));
      };
      return (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label="Une cada elemento con su pareja">
          {shape.options.map((left, idx) => {
            const chosen = map.get(left.id) ?? "";
            return (
              <li key={left.id} className="quiz-pair" data-tone={idx % 6} data-done={chosen ? true : undefined}>
                <label htmlFor={`${id}-m-${idx}`} className="quiz-pair__left">
                  <span className="quiz-pair__shape">
                    <OptionShape index={idx} className="size-4" />
                  </span>
                  <MathText text={left.label} />
                </label>
                <select
                  id={`${id}-m-${idx}`}
                  disabled={disabled}
                  value={chosen}
                  onChange={(e) => set(left.id, e.target.value)}
                  className="quiz-select"
                >
                  <option value="">Elige su pareja…</option>
                  {shape.right.map((r) => (
                    <option key={r.id} value={r.id}>
                      {mathToPlain(r.label)}
                    </option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
      );
    }

    case "ORDERING": {
      const ids = value.length === shape.options.length ? [...value] : shape.options.map((o) => o.id);
      const byId = new Map(shape.options.map((o) => [o.id, o]));
      const move = (from: number, to: number) => {
        if (to < 0 || to >= ids.length) return;
        const next = [...ids];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item!);
        onChange(next);
      };
      const touched = value.length === shape.options.length;
      return (
        <div className="grid gap-3">
          <ol className="grid gap-2.5" aria-label="Ordena los elementos">
            {ids.map((itemId, idx) => {
              const label = byId.get(itemId)?.label ?? "";
              const plain = mathToPlain(label);
              return (
                <li key={itemId} className="quiz-order-item">
                  <span className="quiz-order-item__num">{idx + 1}</span>
                  <span className="flex-1">
                    <MathText text={label} />
                  </span>
                  <button
                    type="button"
                    disabled={disabled || idx === 0}
                    onClick={() => move(idx, idx - 1)}
                    aria-label={`Subir «${plain}»`}
                    className="quiz-order-item__btn"
                  >
                    <ArrowUp className="size-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || idx === ids.length - 1}
                    onClick={() => move(idx, idx + 1)}
                    aria-label={`Bajar «${plain}»`}
                    className="quiz-order-item__btn"
                  >
                    <ArrowDown className="size-5" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ol>
          {!touched && !disabled && (
            <button type="button" onClick={() => onChange(ids)} className="quiz-ghost-btn w-fit">
              <Check className="size-4" aria-hidden /> Este orden es mi respuesta
            </button>
          )}
        </div>
      );
    }

    case "FILL_BLANK":
      return (
        <p className="quiz-hint">
          Escribe tu respuesta en {shape.blanks === 1 ? "el espacio" : `los ${shape.blanks} espacios`} del enunciado.
        </p>
      );

    case "NUMERIC":
      return (
        <div className="quiz-answer-field">
          <label htmlFor={`${id}-num`} className="quiz-answer-field__label">
            Tu respuesta numérica
          </label>
          <div className="flex items-center gap-3">
            <input
              id={`${id}-num`}
              type="text"
              inputMode="decimal"
              {...NO_ASSIST}
              disabled={disabled}
              value={value[0] ?? ""}
              maxLength={40}
              onChange={(e) => onChange([e.target.value])}
              placeholder="Ej. 3,5"
              className="quiz-input tabular-nums"
            />
            {shape.unit && <span className="text-lg font-black text-navy">{shape.unit}</span>}
          </div>
        </div>
      );

    case "SHORT_TEXT":
      return (
        <div className="quiz-answer-field">
          <label htmlFor={`${id}-short`} className="quiz-answer-field__label">
            Tu respuesta
          </label>
          <input
            id={`${id}-short`}
            type="text"
            {...NO_ASSIST}
            disabled={disabled}
            value={value[0] ?? ""}
            maxLength={200}
            onChange={(e) => onChange([e.target.value])}
            placeholder="Escribe tu respuesta"
            className="quiz-input"
          />
        </div>
      );

    case "ESSAY": {
      const words = countWords(value[0] ?? "");
      const short = shape.minWords > 0 && words < shape.minWords;
      const pct = shape.minWords > 0 ? Math.min(100, Math.round((words / shape.minWords) * 100)) : 0;
      return (
        <div className="quiz-answer-field">
          <label htmlFor={`${id}-essay`} className="quiz-answer-field__label">
            Tu respuesta escrita
          </label>
          <textarea
            id={`${id}-essay`}
            rows={8}
            {...NO_ASSIST}
            disabled={disabled}
            value={value[0] ?? ""}
            maxLength={15000}
            onChange={(e) => onChange([e.target.value])}
            placeholder="Escribe con tus propias palabras…"
            className="quiz-input min-h-52 resize-y py-3 text-base leading-relaxed font-normal"
          />
          <div className="flex items-center gap-3">
            {shape.minWords > 0 && (
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                <span
                  className={`block h-full rounded-full transition-[width] ${short ? "bg-orange-solid" : "bg-green-solid"}`}
                  style={{ width: `${pct}%` }}
                />
              </span>
            )}
            <p className={`text-xs font-bold tabular-nums ${short ? "text-orange-solid" : "text-muted"}`} aria-live="polite">
              {words} {words === 1 ? "palabra" : "palabras"}
              {shape.minWords > 0 ? ` · mínimo sugerido: ${shape.minWords}` : ""}
            </p>
          </div>
        </div>
      );
    }
  }
}

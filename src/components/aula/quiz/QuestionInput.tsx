"use client";

import { ArrowDown, ArrowUp, Check } from "lucide-react";
import { useId } from "react";
import { countWords, splitFillBlankPrompt } from "@/modules/aula/quizzes/engine";
import type { PlayerQuestion } from "@/modules/aula/quizzes/queries";

export const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

/** ¿La respuesta cuenta como contestada? (para el progreso y el aviso antes de enviar) */
export function isAnswered(q: PlayerQuestion, value: readonly string[] | undefined): boolean {
  const v = value ?? [];
  if (q.type === "MATCHING") return v.length >= q.shape.options.length && q.shape.options.length > 0;
  if (q.type === "FILL_BLANK") return v.filter((x) => x.trim()).length >= q.shape.blanks;
  return v.some((x) => x.trim().length > 0);
}

/** Enunciado con espacios en blanco (completar) o texto normal. */
export function QuestionPrompt({
  question,
  value,
  onChange,
  disabled,
  className = "text-lg leading-snug font-bold text-navy",
}: {
  question: PlayerQuestion;
  value?: readonly string[];
  onChange?: (next: string[]) => void;
  disabled?: boolean;
  className?: string;
}) {
  if (question.type !== "FILL_BLANK") return <h2 className={`whitespace-pre-line ${className}`}>{question.prompt}</h2>;
  const parts = splitFillBlankPrompt(question.prompt);
  const current = [...(value ?? [])];
  return (
    <p className={`leading-[2.4] ${className}`}>
      {parts.map((p, i) =>
        p.kind === "text" ? (
          <span key={i} className="whitespace-pre-line">
            {p.value}
          </span>
        ) : onChange ? (
          <input
            key={i}
            type="text"
            aria-label={`Espacio ${p.index + 1}`}
            value={current[p.index] ?? ""}
            disabled={disabled}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={120}
            onChange={(e) => {
              const next = Array.from({ length: question.shape.blanks }, (_, k) => current[k] ?? "");
              next[p.index] = e.target.value;
              onChange(next);
            }}
            className="mx-1 inline-block w-40 max-w-[70vw] rounded-control border-2 border-line-2 bg-white px-2 py-0.5 align-baseline text-base font-semibold text-navy focus:border-sky-solid focus:outline-none"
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

/** Controles de respuesta para cada tipo de pregunta (táctiles y accesibles con teclado). */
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
      return (
        <div className="grid gap-2.5" role="group" aria-label="Opciones de respuesta">
          {shape.options.map((opt, idx) => {
            const selected = value.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                onClick={() =>
                  onChange(
                    multi ? (selected ? value.filter((v) => v !== opt.id) : [...value, opt.id]) : [opt.id],
                  )
                }
                className={`flex w-full items-center gap-3.5 rounded-card border-2 px-4 py-3.5 text-left transition-colors ${
                  selected ? "border-cobalt bg-sky-l/40" : "border-line bg-white hover:border-sky-solid/60 hover:bg-cloud/60"
                }`}
              >
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-control text-xs font-black ${
                    selected ? "bg-cobalt text-white" : "bg-cloud text-navy"
                  }`}
                >
                  {selected ? <Check className="size-4" aria-hidden /> : (OPTION_LETTERS[idx] ?? idx + 1)}
                </span>
                <span className="flex-1 text-sm font-semibold text-navy">{opt.label}</span>
              </button>
            );
          })}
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
        <ul className="grid gap-2.5" aria-label="Une cada elemento con su pareja">
          {shape.options.map((left, idx) => (
            <li
              key={left.id}
              className="grid gap-2 rounded-card border-2 border-line bg-white p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center"
            >
              <label htmlFor={`${id}-m-${idx}`} className="text-sm font-bold text-navy">
                {left.label}
              </label>
              <select
                id={`${id}-m-${idx}`}
                disabled={disabled}
                value={map.get(left.id) ?? ""}
                onChange={(e) => set(left.id, e.target.value)}
                className="input min-h-11 text-sm font-semibold"
              >
                <option value="">Elige su pareja…</option>
                {shape.right.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </li>
          ))}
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
        <div className="grid gap-2">
          <ol className="grid gap-2" aria-label="Ordena los elementos">
            {ids.map((itemId, idx) => (
              <li
                key={itemId}
                className="flex items-center gap-2 rounded-card border-2 border-line bg-white py-2 pr-2 pl-3"
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-control bg-navy text-xs font-black text-white tabular-nums">
                  {idx + 1}
                </span>
                <span className="flex-1 text-sm font-semibold text-navy">{byId.get(itemId)?.label}</span>
                <button
                  type="button"
                  disabled={disabled || idx === 0}
                  onClick={() => move(idx, idx - 1)}
                  aria-label={`Subir «${byId.get(itemId)?.label}»`}
                  className="grid size-10 place-items-center rounded-control border border-line-2 text-navy hover:bg-cloud disabled:opacity-30"
                >
                  <ArrowUp className="size-4" aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={disabled || idx === ids.length - 1}
                  onClick={() => move(idx, idx + 1)}
                  aria-label={`Bajar «${byId.get(itemId)?.label}»`}
                  className="grid size-10 place-items-center rounded-control border border-line-2 text-navy hover:bg-cloud disabled:opacity-30"
                >
                  <ArrowDown className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ol>
          {!touched && !disabled && (
            <button
              type="button"
              onClick={() => onChange(ids)}
              className="w-fit text-xs font-bold text-sky-solid underline-offset-2 hover:underline"
            >
              Dejar este orden como mi respuesta
            </button>
          )}
        </div>
      );
    }

    case "FILL_BLANK":
      return (
        <p className="text-xs text-muted">
          Escribe tu respuesta en {shape.blanks === 1 ? "el espacio" : `los ${shape.blanks} espacios`} del enunciado.
        </p>
      );

    case "NUMERIC":
      return (
        <div className="flex max-w-sm items-center gap-2">
          <label htmlFor={`${id}-num`} className="sr-only">
            Tu respuesta numérica
          </label>
          <input
            id={`${id}-num`}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            disabled={disabled}
            value={value[0] ?? ""}
            maxLength={40}
            onChange={(e) => onChange([e.target.value])}
            placeholder="Ej. 3,5"
            className="input min-h-12 flex-1 text-lg font-bold tabular"
          />
          {shape.unit && <span className="text-sm font-bold text-muted">{shape.unit}</span>}
        </div>
      );

    case "SHORT_TEXT":
      return (
        <div className="max-w-lg">
          <label htmlFor={`${id}-short`} className="sr-only">
            Tu respuesta
          </label>
          <input
            id={`${id}-short`}
            type="text"
            autoComplete="off"
            disabled={disabled}
            value={value[0] ?? ""}
            maxLength={200}
            onChange={(e) => onChange([e.target.value])}
            placeholder="Escribe tu respuesta"
            className="input min-h-12 text-base"
          />
        </div>
      );

    case "ESSAY": {
      const words = countWords(value[0] ?? "");
      const short = shape.minWords > 0 && words < shape.minWords;
      return (
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-essay`} className="sr-only">
            Tu respuesta escrita
          </label>
          <textarea
            id={`${id}-essay`}
            rows={8}
            disabled={disabled}
            value={value[0] ?? ""}
            maxLength={15000}
            onChange={(e) => onChange([e.target.value])}
            placeholder="Escribe tu respuesta con tus propias palabras…"
            className="input min-h-48 resize-y py-3 text-base font-normal leading-relaxed"
          />
          <p className={`text-xs font-semibold tabular-nums ${short ? "text-orange-solid" : "text-muted"}`} aria-live="polite">
            {words} {words === 1 ? "palabra" : "palabras"}
            {shape.minWords > 0 ? ` · mínimo sugerido: ${shape.minWords}` : ""}
          </p>
        </div>
      );
    }
  }
}

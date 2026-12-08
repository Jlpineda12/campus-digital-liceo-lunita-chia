"use client";

import { ArrowDown, ArrowUp, Check, CheckSquare, Headphones, ImagePlus, PenLine, Plus, Trash2, X } from "lucide-react";
import { useId, useMemo, useRef, useState, useTransition } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import type { QuestionType } from "@/db/schema/aula";
import { addQuizQuestionAction } from "@/modules/aula/quizzes/actions";
import { QUESTION_TYPE_HINTS, QUESTION_TYPE_LABELS } from "@/modules/aula/quizzes/engine";
import { hasMath } from "@/modules/aula/quizzes/math";
import type { PlayerQuestion } from "@/modules/aula/quizzes/queries";
import { FormulaToolbar } from "./FormulaToolbar";
import { MathText } from "./MathText";
import { OPTION_LETTERS, QuestionInput } from "./QuestionInput";
import "./quiz-stage.css";

interface Opt {
  id: string;
  label: string;
}
interface Pair {
  leftId: string;
  left: string;
  rightId: string;
  right: string;
}

/** Tipos agrupados como los piensa el docente: cerradas (nota automática) y abiertas. */
const TYPE_GROUPS: Array<{ label: string; hint: string; Icon: typeof CheckSquare; types: QuestionType[] }> = [
  {
    label: "Cerradas",
    hint: "El estudiante elige; nota automática.",
    Icon: CheckSquare,
    types: ["SINGLE_CHOICE", "MULTI_CHOICE", "TRUE_FALSE", "MATCHING", "ORDERING"],
  },
  {
    label: "Respuesta escrita",
    hint: "Escribe una respuesta exacta; nota automática.",
    Icon: PenLine,
    types: ["FILL_BLANK", "SHORT_TEXT", "NUMERIC"],
  },
  {
    label: "Abierta",
    hint: "Respuesta libre; la calificas tú.",
    Icon: PenLine,
    types: ["ESSAY"],
  },
];

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const newId = (prefix: string) => `${prefix}${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;

const emptyChoices = (): Opt[] => [
  { id: "opt-a", label: "" },
  { id: "opt-b", label: "" },
  { id: "opt-c", label: "" },
  { id: "opt-d", label: "" },
];
const TRUE_FALSE: Opt[] = [
  { id: "opt-true", label: "Verdadero" },
  { id: "opt-false", label: "Falso" },
];
const emptyPairs = (): Pair[] => [
  { leftId: "l-1", left: "", rightId: "r-1", right: "" },
  { leftId: "l-2", left: "", rightId: "r-2", right: "" },
  { leftId: "l-3", left: "", rightId: "r-3", right: "" },
];
const emptyItems = (): Opt[] => [
  { id: "i-1", label: "" },
  { id: "i-2", label: "" },
  { id: "i-3", label: "" },
];

const smallIconBtn =
  "grid size-9 shrink-0 place-items-center rounded-control border border-line-2 text-muted hover:bg-cloud hover:text-navy disabled:opacity-30";

/** Constructor de preguntas: un solo formulario que cambia según el tipo. */
export function QuestionComposer({ courseAssignmentId, activityId, onDone }: { courseAssignmentId: string; activityId: string; onDone?: () => void }) {
  const fid = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  /** Último campo de texto enfocado: destino de la barra de fórmulas e íconos. */
  const lastFieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [pending, startTransition] = useTransition();

  const [type, setType] = useState<QuestionType>("SINGLE_CHOICE");
  const [prompt, setPrompt] = useState("");
  const [choices, setChoices] = useState<Opt[]>(emptyChoices);
  const [correct, setCorrect] = useState<string[]>([]);
  const [pairs, setPairs] = useState<Pair[]>(emptyPairs);
  const [distractors, setDistractors] = useState<Opt[]>([]);
  const [items, setItems] = useState<Opt[]>(emptyItems);
  const [numeric, setNumeric] = useState({ value: "", tolerance: "", unit: "" });
  const [accepted, setAccepted] = useState("");
  const [essay, setEssay] = useState({ minWords: "", guide: "" });
  const [preview, setPreview] = useState<string | null>(null);
  const [audioPreview, setAudioPreview] = useState<string | null>(null);
  const [previewAnswer, setPreviewAnswer] = useState<string[]>([]);
  const [saveToBank, setSaveToBank] = useState(true);

  function reset() {
    formRef.current?.reset();
    setPrompt("");
    setChoices(emptyChoices());
    setCorrect([]);
    setPairs(emptyPairs());
    setDistractors([]);
    setItems(emptyItems());
    setNumeric({ value: "", tolerance: "", unit: "" });
    setAccepted("");
    setEssay({ minWords: "", guide: "" });
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    if (audioPreview) URL.revokeObjectURL(audioPreview);
    setAudioPreview(null);
    setPreviewAnswer([]);
    setSaveToBank(true);
  }

  function pickType(next: QuestionType) {
    setType(next);
    setCorrect(next === "TRUE_FALSE" ? ["opt-true"] : []);
    if (next === "TRUE_FALSE") setChoices(TRUE_FALSE);
    else if (type === "TRUE_FALSE") setChoices(emptyChoices());
  }

  function buildSpec(): unknown {
    switch (type) {
      case "SINGLE_CHOICE":
      case "MULTI_CHOICE":
      case "TRUE_FALSE": {
        const options = choices.map((o) => ({ id: o.id, label: o.label.trim() })).filter((o) => o.label);
        return { type, options, correct: correct.filter((c) => options.some((o) => o.id === c)) };
      }
      case "MATCHING": {
        const filled = pairs.filter((p) => p.left.trim() || p.right.trim());
        return {
          type,
          left: filled.map((p) => ({ id: p.leftId, label: p.left.trim() })),
          right: [
            ...filled.map((p) => ({ id: p.rightId, label: p.right.trim() })),
            ...distractors.filter((d) => d.label.trim()).map((d) => ({ id: d.id, label: d.label.trim() })),
          ],
          pairs: Object.fromEntries(filled.map((p) => [p.leftId, p.rightId])),
        };
      }
      case "ORDERING":
        return { type, items: items.filter((i) => i.label.trim()).map((i) => ({ id: i.id, label: i.label.trim() })) };
      case "FILL_BLANK":
        return { type };
      case "NUMERIC":
        return {
          type,
          value: numeric.value.replace(",", "."),
          tolerance: numeric.tolerance.replace(",", ".") || "0",
          unit: numeric.unit,
        };
      case "SHORT_TEXT":
        return {
          type,
          accepted: accepted
            .split(/\n|;/)
            .map((s) => s.trim())
            .filter(Boolean),
        };
      case "ESSAY":
        return { type, minWords: essay.minWords || "0", guide: essay.guide };
    }
  }

  function submit(formData: FormData) {
    formData.set("specJson", JSON.stringify(buildSpec()));
    formData.set("prompt", prompt);
    startTransition(async () => {
      const res = await addQuizQuestionAction(formData);
      if (res.status === "success") {
        emitToast({ title: "Pregunta agregada", description: res.message, tone: "success" });
        reset();
        onDone?.();
      } else {
        emitToast({ title: "Revisa la pregunta", description: res.message ?? "Intenta de nuevo.", tone: "error" });
      }
    });
  }

  function insertBlank() {
    const el = promptRef.current;
    const token = "[[respuesta]]";
    if (!el) return setPrompt((p) => `${p}${p.endsWith(" ") || !p ? "" : " "}${token}`);
    const start = el.selectionStart ?? prompt.length;
    const end = el.selectionEnd ?? prompt.length;
    const selected = prompt.slice(start, end).trim();
    const insert = selected ? `[[${selected}]]` : token;
    setPrompt(prompt.slice(0, start) + insert + prompt.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      if (!selected) el.setSelectionRange(start + 2, start + 2 + "respuesta".length);
    });
  }

  const isChoice = type === "SINGLE_CHOICE" || type === "MULTI_CHOICE" || type === "TRUE_FALSE";

  // Vista previa tal como la verá el estudiante (fichas grandes, fórmulas e íconos).
  const previewQuestion = useMemo<PlayerQuestion | null>(() => {
    if (!prompt.trim()) return null;
    const options = isChoice ? choices.filter((o) => o.label.trim()) : type === "ORDERING" ? items.filter((i) => i.label.trim()) : [];
    return {
      id: "preview",
      type,
      prompt,
      points: 1,
      hasImage: false,
      imageAlt: "",
      hasAudio: false,
      audioMaxPlays: 0,
      shape: {
        options: type === "MATCHING" ? pairs.filter((p) => p.left.trim()).map((p) => ({ id: p.leftId, label: p.left })) : options,
        right: type === "MATCHING" ? pairs.filter((p) => p.right.trim()).map((p) => ({ id: p.rightId, label: p.right })) : [],
        blanks: type === "FILL_BLANK" ? (prompt.match(/\[\[[^\]]+\]\]/g)?.length ?? 0) : 0,
        unit: numeric.unit,
        minWords: Number(essay.minWords) || 0,
      },
    };
  }, [prompt, type, isChoice, choices, items, pairs, numeric.unit, essay.minWords]);
  const showMathHint = hasMath(prompt) || choices.some((c) => hasMath(c.label));

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
      onFocusCapture={(e) => {
        const t = e.target;
        if ((t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && t.type === "text")) && !t.readOnly) {
          lastFieldRef.current = t;
        }
      }}
      className="card grid gap-5 bg-white"
    >
      <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
      <input type="hidden" name="activityId" value={activityId} />

      <fieldset className="grid gap-3">
        <legend className="mb-1 text-xs font-bold text-navy">Tipo de pregunta</legend>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,0.7fr)]">
          {TYPE_GROUPS.map((g) => (
            <div key={g.label} className="grid content-start gap-2 rounded-control border border-line bg-bg-2/60 p-2.5">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-navy">
                <g.Icon className="size-3.5 text-cobalt" aria-hidden /> {g.label}
                <span className="font-semibold text-muted">· {g.hint}</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {g.types.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={type === t}
                    onClick={() => pickType(t)}
                    className={`min-h-9 rounded-control border px-3 py-1.5 text-left text-xs font-bold transition-colors ${
                      type === t ? "border-cobalt bg-sky-l/45 text-navy" : "border-line bg-white text-muted hover:border-sky-solid/60 hover:text-navy"
                    }`}
                  >
                    {QUESTION_TYPE_LABELS[t]}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted">{QUESTION_TYPE_HINTS[type]}</p>
      </fieldset>

      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label htmlFor={`${fid}-p`} className="text-xs font-bold text-navy">
            Enunciado
          </label>
          {type === "FILL_BLANK" && (
            <button type="button" onClick={insertBlank} className="text-xs font-bold text-sky-solid hover:underline">
              + Insertar espacio en blanco
            </button>
          )}
        </div>
        <textarea
          id={`${fid}-p`}
          ref={(el) => {
            promptRef.current = el;
            if (el && !lastFieldRef.current) lastFieldRef.current = el;
          }}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={type === "FILL_BLANK" ? 4 : 3}
          maxLength={2000}
          required
          className="input resize-y py-2"
          placeholder={
            type === "FILL_BLANK"
              ? "Ej. La capital de Colombia es [[Bogotá|Bogota]] y está en la región [[andina]]."
              : "Escribe la pregunta tal como la leerá el estudiante."
          }
        />
        <FormulaToolbar targetRef={lastFieldRef} />
        {type === "FILL_BLANK" && (
          <p className="text-xs text-muted">
            Encierra cada respuesta entre <code className="rounded bg-cloud px-1">[[ ]]</code>. Separa variantes aceptadas con{" "}
            <code className="rounded bg-cloud px-1">|</code>. No importan tildes ni mayúsculas.
          </p>
        )}
      </div>

      {/* ---------------- Editor por tipo ---------------- */}
      {isChoice && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-xs font-bold text-navy">
            Opciones · {type === "MULTI_CHOICE" ? "marca todas las correctas" : "marca la correcta"}
          </legend>
          {choices.map((o, idx) => {
            const isRight = correct.includes(o.id);
            return (
              <div key={o.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setCorrect((c) => (type === "MULTI_CHOICE" ? (isRight ? c.filter((x) => x !== o.id) : [...c, o.id]) : [o.id]))
                  }
                  aria-pressed={isRight}
                  aria-label={`Marcar opción ${OPTION_LETTERS[idx]} como correcta`}
                  className={`grid size-10 shrink-0 place-items-center rounded-control border-2 text-xs font-black ${
                    isRight ? "border-green-solid bg-green-l text-green-solid" : "border-line-2 bg-white text-muted hover:border-green-solid/50"
                  }`}
                >
                  {isRight ? <Check className="size-4" aria-hidden /> : OPTION_LETTERS[idx]}
                </button>
                <input
                  value={o.label}
                  readOnly={type === "TRUE_FALSE"}
                  onChange={(e) => setChoices((list) => list.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)))}
                  maxLength={300}
                  aria-label={`Texto de la opción ${OPTION_LETTERS[idx]}`}
                  placeholder={`Opción ${OPTION_LETTERS[idx]}`}
                  className="input min-h-10 flex-1"
                />
                {type !== "TRUE_FALSE" && (
                  <button
                    type="button"
                    disabled={choices.length <= 2}
                    onClick={() => {
                      setChoices((list) => list.filter((x) => x.id !== o.id));
                      setCorrect((c) => c.filter((x) => x !== o.id));
                    }}
                    aria-label={`Quitar opción ${OPTION_LETTERS[idx]}`}
                    className={smallIconBtn}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                )}
              </div>
            );
          })}
          {type !== "TRUE_FALSE" && choices.length < 6 && (
            <button
              type="button"
              onClick={() => setChoices((list) => [...list, { id: newId("opt-"), label: "" }])}
              className="w-fit text-xs font-bold text-sky-solid hover:underline"
            >
              + Agregar opción
            </button>
          )}
        </fieldset>
      )}

      {type === "MATCHING" && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-xs font-bold text-navy">Parejas correctas (el estudiante las verá revueltas)</legend>
          {pairs.map((p, idx) => (
            <div key={p.leftId} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2">
              <input
                value={p.left}
                onChange={(e) => setPairs((l) => l.map((x) => (x.leftId === p.leftId ? { ...x, left: e.target.value } : x)))}
                maxLength={300}
                aria-label={`Elemento ${idx + 1}`}
                placeholder={`Elemento ${idx + 1}`}
                className="input min-h-10"
              />
              <span className="text-muted" aria-hidden>
                →
              </span>
              <input
                value={p.right}
                onChange={(e) => setPairs((l) => l.map((x) => (x.leftId === p.leftId ? { ...x, right: e.target.value } : x)))}
                maxLength={300}
                aria-label={`Pareja del elemento ${idx + 1}`}
                placeholder="Su pareja"
                className="input min-h-10"
              />
              <button
                type="button"
                disabled={pairs.length <= 2}
                onClick={() => setPairs((l) => l.filter((x) => x.leftId !== p.leftId))}
                aria-label={`Quitar pareja ${idx + 1}`}
                className={smallIconBtn}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          ))}
          {pairs.length < 8 && (
            <button
              type="button"
              onClick={() => setPairs((l) => [...l, { leftId: newId("l-"), left: "", rightId: newId("r-"), right: "" }])}
              className="w-fit text-xs font-bold text-sky-solid hover:underline"
            >
              + Agregar pareja
            </button>
          )}
          <div className="mt-2 grid gap-2 rounded-control bg-cloud/60 p-3">
            <p className="text-xs font-bold text-navy">Distractores (opcional): respuestas de la derecha que no son pareja de nadie</p>
            {distractors.map((d, idx) => (
              <div key={d.id} className="flex items-center gap-2">
                <input
                  value={d.label}
                  onChange={(e) => setDistractors((l) => l.map((x) => (x.id === d.id ? { ...x, label: e.target.value } : x)))}
                  maxLength={300}
                  aria-label={`Distractor ${idx + 1}`}
                  className="input min-h-10 flex-1"
                />
                <button
                  type="button"
                  onClick={() => setDistractors((l) => l.filter((x) => x.id !== d.id))}
                  aria-label={`Quitar distractor ${idx + 1}`}
                  className={smallIconBtn}
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
            ))}
            {pairs.length + distractors.length < 10 && (
              <button
                type="button"
                onClick={() => setDistractors((l) => [...l, { id: newId("d-"), label: "" }])}
                className="w-fit text-xs font-bold text-sky-solid hover:underline"
              >
                + Agregar distractor
              </button>
            )}
          </div>
        </fieldset>
      )}

      {type === "ORDERING" && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-xs font-bold text-navy">Escríbelos en el orden correcto (el estudiante los verá revueltos)</legend>
          {items.map((it, idx) => (
            <div key={it.id} className="flex items-center gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-control bg-navy text-xs font-black text-white tabular-nums">
                {idx + 1}
              </span>
              <input
                value={it.label}
                onChange={(e) => setItems((l) => l.map((x) => (x.id === it.id ? { ...x, label: e.target.value } : x)))}
                maxLength={300}
                aria-label={`Paso ${idx + 1}`}
                placeholder={`Paso ${idx + 1}`}
                className="input min-h-10 flex-1"
              />
              <button
                type="button"
                disabled={idx === 0}
                onClick={() =>
                  setItems((l) => {
                    const n = [...l];
                    [n[idx - 1], n[idx]] = [n[idx]!, n[idx - 1]!];
                    return n;
                  })
                }
                aria-label={`Subir paso ${idx + 1}`}
                className={smallIconBtn}
              >
                <ArrowUp className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                disabled={idx === items.length - 1}
                onClick={() =>
                  setItems((l) => {
                    const n = [...l];
                    [n[idx + 1], n[idx]] = [n[idx]!, n[idx + 1]!];
                    return n;
                  })
                }
                aria-label={`Bajar paso ${idx + 1}`}
                className={smallIconBtn}
              >
                <ArrowDown className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                disabled={items.length <= 2}
                onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))}
                aria-label={`Quitar paso ${idx + 1}`}
                className={smallIconBtn}
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
          ))}
          {items.length < 8 && (
            <button
              type="button"
              onClick={() => setItems((l) => [...l, { id: newId("i-"), label: "" }])}
              className="w-fit text-xs font-bold text-sky-solid hover:underline"
            >
              + Agregar paso
            </button>
          )}
        </fieldset>
      )}

      {type === "NUMERIC" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-nv`} className="text-xs font-bold text-navy">
              Respuesta correcta
            </label>
            <input
              id={`${fid}-nv`}
              inputMode="decimal"
              value={numeric.value}
              onChange={(e) => setNumeric((n) => ({ ...n, value: e.target.value }))}
              placeholder="Ej. 12,5"
              className="input min-h-10 tabular-nums"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-nt`} className="text-xs font-bold text-navy">
              Margen aceptado (±)
            </label>
            <input
              id={`${fid}-nt`}
              inputMode="decimal"
              value={numeric.tolerance}
              onChange={(e) => setNumeric((n) => ({ ...n, tolerance: e.target.value }))}
              placeholder="0"
              className="input min-h-10 tabular-nums"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-nu`} className="text-xs font-bold text-navy">
              Unidad (opcional)
            </label>
            <input
              id={`${fid}-nu`}
              value={numeric.unit}
              maxLength={20}
              onChange={(e) => setNumeric((n) => ({ ...n, unit: e.target.value }))}
              placeholder="cm, kg, $…"
              className="input min-h-10"
            />
          </div>
        </div>
      )}

      {type === "SHORT_TEXT" && (
        <div className="grid gap-1.5">
          <label htmlFor={`${fid}-sa`} className="text-xs font-bold text-navy">
            Respuestas aceptadas (una por línea)
          </label>
          <textarea
            id={`${fid}-sa`}
            rows={3}
            value={accepted}
            onChange={(e) => setAccepted(e.target.value)}
            className="input resize-y py-2"
            placeholder={"fotosíntesis\nla fotosíntesis"}
          />
          <p className="text-xs text-muted">Se comparan sin tildes, mayúsculas ni espacios de más.</p>
        </div>
      )}

      {type === "ESSAY" && (
        <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-ew`} className="text-xs font-bold text-navy">
              Mínimo de palabras
            </label>
            <input
              id={`${fid}-ew`}
              type="number"
              min={0}
              max={1000}
              value={essay.minWords}
              onChange={(e) => setEssay((s) => ({ ...s, minWords: e.target.value }))}
              placeholder="0"
              className="input min-h-10 tabular-nums"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${fid}-eg`} className="text-xs font-bold text-navy">
              Guía de calificación (solo tú la ves)
            </label>
            <textarea
              id={`${fid}-eg`}
              rows={2}
              maxLength={2000}
              value={essay.guide}
              onChange={(e) => setEssay((s) => ({ ...s, guide: e.target.value }))}
              className="input resize-y py-2"
              placeholder="Ej. 2 pts idea principal, 2 pts ejemplos, 1 pt ortografía."
            />
          </div>
        </div>
      )}

      {/* ---------------- Metadatos ---------------- */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <label htmlFor={`${fid}-pts`} className="text-xs font-bold text-navy">
            Puntos
          </label>
          <input id={`${fid}-pts`} name="points" inputMode="decimal" defaultValue="1" className="input min-h-10 tabular-nums" />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${fid}-dif`} className="text-xs font-bold text-navy">
            Dificultad
          </label>
          <select id={`${fid}-dif`} name="difficulty" defaultValue="MEDIO" className="input min-h-10">
            <option value="BASICO">Básica</option>
            <option value="MEDIO">Media</option>
            <option value="ALTO">Alta</option>
          </select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${fid}-cmp`} className="text-xs font-bold text-navy">
            Competencia / tema (opcional)
          </label>
          <input id={`${fid}-cmp`} name="competency" maxLength={160} className="input min-h-10" placeholder="Ej. Fracciones" />
        </div>
      </div>

      <div className="grid gap-1.5">
        <label htmlFor={`${fid}-fb`} className="text-xs font-bold text-navy">
          Retroalimentación (se muestra al revisar)
        </label>
        <textarea
          id={`${fid}-fb`}
          name="feedback"
          rows={2}
          maxLength={1000}
          className="input resize-y py-2"
          placeholder="Explica por qué la respuesta es esa o dónde repasar."
        />
      </div>

      <div className="grid gap-3 rounded-control border border-dashed border-line-2 p-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <label className={`${pillButtonClass({ variant: "outline", size: "sm" })} cursor-pointer`}>
          <Headphones aria-hidden /> {audioPreview ? "Cambiar audio" : "Audio (opcional)"}
          <input
            type="file"
            name="questionAudio"
            accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,audio/webm"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (audioPreview) URL.revokeObjectURL(audioPreview);
              if (!f) return setAudioPreview(null);
              if (f.size > MAX_AUDIO_BYTES) {
                emitToast({ title: "Audio muy pesado", description: "Máximo 8 MB (MP3, M4A, OGG, WAV o WebM).", tone: "error" });
                e.target.value = "";
                return setAudioPreview(null);
              }
              setAudioPreview(URL.createObjectURL(f));
            }}
          />
        </label>
        {audioPreview ? (
          <div className="flex flex-wrap items-center gap-3">
            <audio src={audioPreview} controls className="h-10 max-w-full flex-1" />
            <label className="inline-flex items-center gap-2 text-xs font-bold text-navy">
              Reproducciones
              <select name="audioMaxPlays" defaultValue="2" className="input min-h-9 w-auto">
                <option value="0">Sin límite</option>
                <option value="1">1 vez</option>
                <option value="2">2 veces</option>
                <option value="3">3 veces</option>
              </select>
            </label>
          </div>
        ) : (
          <p className="text-xs text-muted">Listening de inglés, dictados o canciones. Puedes limitar cuántas veces se escucha.</p>
        )}
      </div>

      <div className="grid gap-3 rounded-control border border-dashed border-line-2 p-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <label className={`${pillButtonClass({ variant: "outline", size: "sm" })} cursor-pointer`}>
          <ImagePlus aria-hidden /> {preview ? "Cambiar imagen" : "Imagen (opcional)"}
          <input
            type="file"
            name="questionImage"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (preview) URL.revokeObjectURL(preview);
              if (!f) return setPreview(null);
              if (f.size > MAX_IMAGE_BYTES) {
                emitToast({ title: "Imagen muy pesada", description: "Máximo 4 MB (PNG, JPG o WebP).", tone: "error" });
                e.target.value = "";
                return setPreview(null);
              }
              setPreview(URL.createObjectURL(f));
            }}
          />
        </label>
        {preview ? (
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="" className="h-16 w-auto rounded border border-line object-contain" />
            <input name="imageAlt" maxLength={240} className="input min-h-10 flex-1" placeholder="Describe la imagen (para lectores de pantalla)" />
          </div>
        ) : (
          <p className="text-xs text-muted">Gráficas, mapas o ejercicios. Se guardan en privado, nunca en una carpeta pública.</p>
        )}
      </div>

      {previewQuestion && (
        <section aria-label="Vista previa para el estudiante" className="quiz-preview grid gap-3">
          <p className="text-[0.7rem] font-extrabold tracking-wider text-white/80 uppercase">Así lo verá el estudiante</p>
          <div className="quiz-stage__card">
            <p className="quiz-prompt">
              <MathText text={previewQuestion.prompt.replace(/\[\[([^\]|]+)[^\]]*\]\]/g, "____")} />
            </p>
          </div>
          {type !== "FILL_BLANK" && (
            <div className={isChoice ? "" : "quiz-stage__answers--panel"}>
              <QuestionInput question={previewQuestion} value={previewAnswer} onChange={setPreviewAnswer} />
            </div>
          )}
          {showMathHint && <p className="text-xs text-white/80">Las fórmulas se dibujan igual que en el cuestionario.</p>}
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="grid gap-1.5">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-navy">
            <input
              type="checkbox"
              name="saveToBank"
              defaultChecked
              onChange={(e) => setSaveToBank(e.target.checked)}
              className="size-4 accent-cobalt"
            />
            Guardar también en el banco de la materia
          </label>
          {saveToBank && (
            <label className="inline-flex cursor-pointer items-center gap-2 pl-6 text-xs text-muted">
              <input type="checkbox" name="bankPrivate" className="size-3.5 accent-cobalt" />
              Solo para mí (no compartir con otros docentes del área)
            </label>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={reset} className={pillButtonClass({ variant: "outline", size: "sm" })}>
            <Trash2 aria-hidden /> Limpiar
          </button>
          <button type="submit" disabled={pending} className={pillButtonClass({ variant: "navy", size: "sm" })}>
            <Plus aria-hidden /> {pending ? "Guardando…" : "Agregar pregunta"}
          </button>
        </div>
      </div>
    </form>
  );
}

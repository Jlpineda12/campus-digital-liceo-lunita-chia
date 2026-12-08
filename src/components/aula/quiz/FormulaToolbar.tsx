"use client";

import { Sigma, Smile, Superscript } from "lucide-react";
import { useId, useState, type RefObject } from "react";

/**
 * Barra para insertar fórmulas, símbolos e íconos en el último campo de texto
 * enfocado del formulario (enunciado u opciones). Los botones no roban el foco
 * del campo con el mouse; con teclado se recuerda el último campo usado.
 */

type Snippet = { label: string; insert: string; title: string; select?: [number, number] };

const FORMULAS: Snippet[] = [
  { label: "a⁄b", insert: "$\\frac{1}{2}$", title: "Fracción", select: [7, 8] },
  { label: "xⁿ", insert: "$x^{2}$", title: "Potencia", select: [4, 5] },
  { label: "√x", insert: "$\\sqrt{x}$", title: "Raíz cuadrada", select: [7, 8] },
  { label: "∛x", insert: "$\\sqrt[3]{x}$", title: "Raíz cúbica", select: [10, 11] },
  { label: "x₁", insert: "$x_{1}$", title: "Subíndice", select: [4, 5] },
  { label: "a·b", insert: "$a \\cdot b$", title: "Producto" },
  { label: "|x|", insert: "$\\left| x \\right|$", title: "Valor absoluto" },
  { label: "π r²", insert: "$\\pi r^{2}$", title: "Área del círculo" },
  { label: "∑", insert: "$\\sum_{i=1}^{n} i$", title: "Sumatoria" },
  { label: "x = …", insert: "$$x = \\frac{-b \\pm \\sqrt{b^{2}-4ac}}{2a}$$", title: "Fórmula centrada (ejemplo cuadrática)" },
];

const SYMBOLS = ["×", "÷", "±", "−", "≤", "≥", "≠", "≈", "=", "π", "∞", "°", "√", "²", "³", "½", "¼", "¾", "→", "⇒", "∠", "△", "⊥", "∥", "∈", "∪", "∩", "∅", "Σ", "Δ", "α", "β", "θ", "µ", "€", "%"];

const ICONS = ["🍎", "🍌", "🍓", "🍕", "⭐", "🌙", "☀️", "🌍", "🚀", "🐶", "🐱", "🐟", "🦋", "🌳", "🌱", "💧", "🔥", "⚡", "🧪", "🔬", "🧮", "📏", "📐", "✏️", "📚", "🎵", "⚽", "🏠", "🚗", "💰", "⏰", "❤️", "👍", "✅", "❌", "❓"];

const TABS = [
  { key: "formulas", label: "Fórmulas", Icon: Superscript },
  { key: "symbols", label: "Símbolos", Icon: Sigma },
  { key: "icons", label: "Íconos", Icon: Smile },
] as const;

type TabKey = (typeof TABS)[number]["key"];
type TextField = HTMLInputElement | HTMLTextAreaElement;

/** Inserta texto en un campo controlado por React (dispara `input` para actualizar el estado). */
function insertAtCursor(el: TextField, text: string, select?: [number, number]) {
  if (el.readOnly || el.disabled) return;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, next);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  const [a, b] = select ?? [text.length, text.length];
  el.setSelectionRange(start + a, start + b);
}

export function FormulaToolbar({ targetRef }: { targetRef: RefObject<TextField | null> }) {
  const [tab, setTab] = useState<TabKey>("formulas");
  const id = useId();
  const put = (text: string, select?: [number, number]) => {
    const el = targetRef.current;
    if (el) insertAtCursor(el, text, select);
  };
  // Evita que el clic con mouse quite el foco (y la selección) del campo.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="grid gap-2 rounded-control border border-line bg-cloud/50 p-2.5">
      <div role="tablist" aria-label="Insertar en el texto" className="flex flex-wrap gap-1.5">
        {TABS.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${id}-${key}`}
            aria-selected={tab === key}
            aria-controls={`${id}-panel`}
            onMouseDown={keepFocus}
            onClick={() => setTab(key)}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-control px-2.5 text-xs font-bold ${
              tab === key ? "bg-navy text-white" : "text-navy hover:bg-white"
            }`}
          >
            <Icon className="size-3.5" aria-hidden /> {label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} className="flex flex-wrap gap-1.5">
        {tab === "formulas" &&
          FORMULAS.map((f) => (
            <button
              key={f.title}
              type="button"
              title={f.title}
              aria-label={`Insertar ${f.title.toLowerCase()}`}
              onMouseDown={keepFocus}
              onClick={() => put(f.insert, f.select)}
              className="min-h-9 min-w-11 rounded-control border border-line-2 bg-white px-2 font-serif text-sm font-semibold text-navy hover:border-cobalt"
            >
              {f.label}
            </button>
          ))}
        {tab === "symbols" &&
          SYMBOLS.map((s) => (
            <button
              key={s}
              type="button"
              aria-label={`Insertar ${s}`}
              onMouseDown={keepFocus}
              onClick={() => put(s)}
              className="grid size-9 place-items-center rounded-control border border-line-2 bg-white text-base font-semibold text-navy hover:border-cobalt"
            >
              {s}
            </button>
          ))}
        {tab === "icons" &&
          ICONS.map((s) => (
            <button
              key={s}
              type="button"
              aria-label={`Insertar ícono ${s}`}
              onMouseDown={keepFocus}
              onClick={() => put(s)}
              className="grid size-9 place-items-center rounded-control border border-line-2 bg-white text-lg hover:border-cobalt"
            >
              {s}
            </button>
          ))}
      </div>
      <p className="px-1 text-xs text-muted">
        Se inserta en el último campo donde escribiste. Las fórmulas van entre signos{" "}
        <code className="rounded bg-white px-1">$</code>, por ejemplo{" "}
        <code className="rounded bg-white px-1">$x^{"{2}"}$</code>. Los precios como $5.000 no se afectan.
      </p>
    </div>
  );
}

/**
 * Fórmulas en enunciados y opciones: el docente escribe LaTeX entre signos `$`
 * (`$\frac{3}{4}$`, `$x^{2}$`) o `$$…$$` para una fórmula centrada.
 *
 * Para no confundir precios en pesos («cuesta $5.000 y $2.000») se usa la regla
 * de Pandoc: tras el `$` de apertura no puede haber espacio, antes del de cierre
 * tampoco, y el de cierre no puede ir seguido de un dígito. `\$` es un signo literal.
 *
 * Módulo puro: lo usan el navegador (vista) y el servidor (validación).
 */

export type MathSegment = { kind: "text"; value: string } | { kind: "math"; value: string; display: boolean };

export const MAX_FORMULA_LENGTH = 400;

export function splitMath(input: string): MathSegment[] {
  const out: MathSegment[] = [];
  let text = "";
  let i = 0;
  const pushText = () => {
    if (text) out.push({ kind: "text", value: text });
    text = "";
  };
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === "\\" && input[i + 1] === "$") {
      text += "$";
      i += 2;
      continue;
    }
    if (ch !== "$") {
      text += ch;
      i++;
      continue;
    }
    // $$ … $$ (bloque)
    if (input[i + 1] === "$") {
      const close = input.indexOf("$$", i + 2);
      const body = close > 0 ? input.slice(i + 2, close) : "";
      if (close > 0 && body.trim() && body.length <= MAX_FORMULA_LENGTH) {
        pushText();
        out.push({ kind: "math", value: body.trim(), display: true });
        i = close + 2;
        continue;
      }
      text += "$$";
      i += 2;
      continue;
    }
    // $ … $ (en línea)
    const next = input[i + 1];
    if (next && !/\s/.test(next)) {
      let j = i + 1;
      let found = -1;
      while (j < input.length && j - i <= MAX_FORMULA_LENGTH + 1) {
        if (input[j] === "\n") break;
        if (input[j] === "\\") {
          j += 2;
          continue;
        }
        if (input[j] === "$") {
          const before = input[j - 1]!;
          const after = input[j + 1];
          if (!/\s/.test(before) && !(after && /\d/.test(after))) found = j;
          break;
        }
        j++;
      }
      if (found > i + 1) {
        pushText();
        out.push({ kind: "math", value: input.slice(i + 1, found), display: false });
        i = found + 1;
        continue;
      }
    }
    text += "$";
    i++;
  }
  pushText();
  return out;
}

export function hasMath(input: string): boolean {
  return splitMath(input).some((s) => s.kind === "math");
}

const SYMBOLS: Record<string, string> = {
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  mp: "∓",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  neq: "≠",
  ne: "≠",
  approx: "≈",
  infty: "∞",
  pi: "π",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  Delta: "Δ",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  sigma: "σ",
  Sigma: "Σ",
  omega: "ω",
  Omega: "Ω",
  degree: "°",
  circ: "°",
  angle: "∠",
  perp: "⊥",
  parallel: "∥",
  in: "∈",
  notin: "∉",
  subset: "⊂",
  cup: "∪",
  cap: "∩",
  emptyset: "∅",
  rightarrow: "→",
  to: "→",
  leftarrow: "←",
  Rightarrow: "⇒",
  Leftrightarrow: "⇔",
  sum: "Σ",
  int: "∫",
  sqrt: "√",
  percent: "%",
};

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", n: "ⁿ", x: "ˣ",
};
const SUBSCRIPT: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋",
};

function mapScript(body: string, table: Record<string, string>, fallback: string): string {
  const chars = [...body];
  return chars.every((c) => table[c]) ? chars.map((c) => table[c]).join("") : `${fallback}(${body})`;
}

/** LaTeX sencillo → texto Unicode legible (listas desplegables, resúmenes, títulos). */
export function texToPlain(tex: string): string {
  let s = tex;
  // \frac{a}{b} → a/b (varias pasadas para anidados sencillos)
  for (let k = 0; k < 4; k++) {
    s = s.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_m, a: string, b: string) => {
      const wrap = (v: string) => (/^[\w.,]+$/.test(v) ? v : `(${v})`);
      return `${wrap(a)}/${wrap(b)}`;
    });
    s = s.replace(/\\sqrt\[([^\]]+)\]\{([^{}]*)\}/g, "$1√($2)");
    s = s.replace(/\\sqrt\{([^{}]*)\}/g, (_m, a: string) => (/^\w+$/.test(a) ? `√${a}` : `√(${a})`));
  }
  s = s.replace(/\^\{([^{}]*)\}/g, (_m, a: string) => mapScript(a, SUPERSCRIPT, "^"));
  s = s.replace(/\^(\w)/g, (_m, a: string) => mapScript(a, SUPERSCRIPT, "^"));
  s = s.replace(/_\{([^{}]*)\}/g, (_m, a: string) => mapScript(a, SUBSCRIPT, "_"));
  s = s.replace(/_(\w)/g, (_m, a: string) => mapScript(a, SUBSCRIPT, "_"));
  s = s.replace(/\\text\{([^{}]*)\}/g, "$1");
  s = s.replace(/\\(left|right)/g, "");
  s = s.replace(/\\([a-zA-Z]+)/g, (_m, name: string) => SYMBOLS[name] ?? name);
  s = s.replace(/\\[,;:! ]/g, " ");
  s = s.replace(/[{}]/g, "");
  return s.replace(/\s+/g, " ").trim();
}

/** Texto con fórmulas → texto plano (sin `$`). */
export function mathToPlain(input: string): string {
  return splitMath(input)
    .map((s) => (s.kind === "text" ? s.value : texToPlain(s.value)))
    .join("");
}

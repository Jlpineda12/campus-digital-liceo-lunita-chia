"use client";

import { useEffect, useMemo, useState } from "react";
import { splitMath, texToPlain, type MathSegment } from "@/modules/aula/quizzes/math";

/**
 * Texto con fórmulas LaTeX (`$…$`) dibujadas como MathML nativo del navegador
 * (lo leen VoiceOver y NVDA). El motor (temml, ~250 KB) se descarga solo cuando
 * una pregunta trae fórmulas; mientras tanto se muestra una versión en texto.
 */

type Temml = typeof import("temml").default;
let engine: Temml | null = null;
let loading: Promise<Temml> | null = null;
const cache = new Map<string, string>();

function loadEngine(): Promise<Temml> {
  loading ??= import("temml").then((m) => (engine = m.default));
  return loading;
}

// Defensa en profundidad: temml sin `trust` no genera enlaces ni scripts, pero si
// algo así apareciera se descarta y se muestra el texto plano.
const UNSAFE_MARKUP = /<(script|iframe|object|embed|a|img|svg|foreignObject|style)\b|\son\w+\s*=|href\s*=|javascript:/i;

function renderTex(tex: string, display: boolean): string | null {
  if (!engine) return null;
  const key = `${display ? "D" : "I"}${tex}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit || null;
  let html = "";
  try {
    html = engine.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      trust: false,
      annotate: true,
      maxSize: [20, 20],
      maxExpand: 200,
      errorColor: "#b91c1c",
    });
  } catch {
    html = "";
  }
  if (UNSAFE_MARKUP.test(html)) html = "";
  if (cache.size > 500) cache.clear();
  cache.set(key, html);
  return html || null;
}

function Segment({ seg }: { seg: MathSegment }) {
  if (seg.kind === "text") return <>{seg.value}</>;
  const html = renderTex(seg.value, seg.display);
  if (!html) {
    return <span className={seg.display ? "my-2 block text-center" : undefined}>{texToPlain(seg.value)}</span>;
  }
  return (
    <span
      className={seg.display ? "math-block" : "math-inline"}
      // MathML generado por temml (sin `trust`) y verificado arriba.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function MathText({ text, className }: { text: string; className?: string }) {
  const segments = useMemo(() => splitMath(text), [text]);
  const needsEngine = segments.some((s) => s.kind === "math");
  const [, setReady] = useState(engine !== null);

  useEffect(() => {
    if (!needsEngine || engine) return;
    let alive = true;
    void loadEngine().then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [needsEngine]);

  if (!needsEngine) return className ? <span className={className}>{text}</span> : <>{text}</>;
  return (
    <span className={className}>
      {segments.map((seg, i) => (
        <Segment key={i} seg={seg} />
      ))}
    </span>
  );
}

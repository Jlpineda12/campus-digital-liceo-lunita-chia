import type { ReactNode } from "react";
import type { QuizMotif } from "@/modules/aula/quizzes/stage-theme";

/**
 * Decoración SVG del escenario de cuestionarios: dibujos de la materia que flotan
 * en el fondo, el cohete de progreso y el sello de hitos. Todo es decorativo
 * (`aria-hidden`), sin imágenes externas y con animación solo si el usuario no
 * pidió reducir el movimiento (ver `quiz-stage.css`).
 */

const S = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const T = { fill: "currentColor", fontWeight: 800, textAnchor: "middle", fontFamily: "var(--font-ui), system-ui" } as const;

const txt = (value: string, size = 26) => (
  <text x="24" y={24 + size * 0.36} fontSize={size} {...T}>
    {value}
  </text>
);

const star = <path {...S} d="M24 8l4.6 9.6 10.4 1.4-7.6 7.2 1.9 10.4L24 31.6l-9.3 5 1.9-10.4L9 19l10.4-1.4z" />;
const moon = <path {...S} d="M31 9a15 15 0 1 0 8 26A13 13 0 0 1 31 9z" />;
const heart = <path {...S} d="M24 39S9 30 9 19.5A7.5 7.5 0 0 1 24 15a7.5 7.5 0 0 1 15 4.5C39 30 24 39 24 39z" />;

const GLYPHS: Record<QuizMotif, ReactNode[]> = {
  math: [
    txt("π", 30),
    txt("√x", 22),
    txt("÷", 30),
    txt("∑", 28),
    <path key="tri" {...S} d="M10 38L24 10l14 28z M17 38v-6h6" />,
    <g key="cmp" {...S}>
      <circle cx="24" cy="24" r="14" />
      <path d="M24 10v28M10 24h28" />
    </g>,
    txt("x²", 24),
    txt("%", 28),
  ],
  science: [
    <g key="atom" {...S}>
      <ellipse cx="24" cy="24" rx="16" ry="6.5" />
      <ellipse cx="24" cy="24" rx="16" ry="6.5" transform="rotate(60 24 24)" />
      <ellipse cx="24" cy="24" rx="16" ry="6.5" transform="rotate(-60 24 24)" />
      <circle cx="24" cy="24" r="2" fill="currentColor" />
    </g>,
    <path key="flask" {...S} d="M19 8h10M21 8v11L11 37a3 3 0 0 0 2.6 4.5h20.8A3 3 0 0 0 37 37L27 19V8M15 30h18" />,
    <path key="leaf" {...S} d="M10 38C10 18 22 10 38 10c0 18-10 28-28 28zM10 38l16-16" />,
    <path key="dna" {...S} d="M16 8c0 10 16 10 16 16s-16 6-16 16M32 8c0 10-16 10-16 16s16 6 16 16M18 14h12M18 34h12" />,
    txt("H₂O", 18),
    star,
  ],
  language: [
    txt("Aa", 24),
    <path key="book" {...S} d="M24 13c-4-3-10-3-14-2v26c4-1 10-1 14 2 4-3 10-3 14-2V11c-4-1-10-1-14 2zM24 13v26" />,
    <path key="quill" {...S} d="M38 10C26 12 16 22 12 36l2 2c14-4 24-14 26-26zM12 38l10-10" />,
    txt("¿?", 24),
    txt("ñ", 30),
    txt("“ ”", 26),
  ],
  english: [
    <g key="hi" {...S}>
      <path d="M10 12h28v18H22l-8 7v-7h-4z" />
    </g>,
    txt("Hi!", 20),
    txt("ABC", 18),
    <path key="phones" {...S} d="M12 30v-6a12 12 0 0 1 24 0v6M12 28h5v10h-5zM31 28h5v10h-5z" />,
    txt("?", 30),
    star,
  ],
  social: [
    <g key="globe" {...S}>
      <circle cx="24" cy="24" r="14" />
      <path d="M10 24h28M24 10c-6 6-6 22 0 28M24 10c6 6 6 22 0 28" />
    </g>,
    <path key="pin" {...S} d="M24 40s-11-11-11-19a11 11 0 0 1 22 0c0 8-11 19-11 19z M24 21m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0" />,
    <path key="compass" {...S} d="M24 8l5 16-5 16-5-16zM8 24h32" />,
    <path key="flag" {...S} d="M12 40V9M12 10h22l-5 7 5 7H12" />,
    star,
  ],
  art: [
    <path key="palette" {...S} d="M24 9C14 9 8 16 8 24s6 15 14 15c3 0 3-3 2-5s0-4 3-4h4c5 0 9-4 9-9 0-7-7-12-16-12zM16 22h.1M21 15h.1M29 15h.1" />,
    <path key="brush" {...S} d="M38 10L22 28M22 28c-4 0-8 3-8 8 0 2-2 3-4 3 6 2 14 0 14-6z" />,
    <path key="spiral" {...S} d="M24 24a3 3 0 0 1 6 0 6 6 0 0 1-12 0 9 9 0 0 1 18 0 12 12 0 0 1-24 0" />,
    star,
    heart,
  ],
  music: [txt("♪", 32), txt("♫", 32), txt("♬", 32), star, txt("♩", 30)],
  sport: [
    <g key="ball" {...S}>
      <circle cx="24" cy="24" r="14" />
      <path d="M24 16l6 4-2 7h-8l-2-7zM24 10v6M30 20l7-3M28 27l4 7M20 27l-4 7M18 20l-7-3" />
    </g>,
    <path key="medal" {...S} d="M17 8l7 12 7-12M24 20m-8 9a8 8 0 1 0 16 0a8 8 0 1 0-16 0" />,
    <path key="watch" {...S} d="M24 14m-13 12a13 13 0 1 0 26 0a13 13 0 1 0-26 0M24 26v-7M21 8h6" />,
    star,
  ],
  tech: [
    <g key="gear" {...S}>
      <circle cx="24" cy="24" r="6" />
      <path d="M24 8v5M24 35v5M8 24h5M35 24h5M12.7 12.7l3.5 3.5M31.8 31.8l3.5 3.5M12.7 35.3l3.5-3.5M31.8 16.2l3.5-3.5" />
    </g>,
    <path key="chip" {...S} d="M15 15h18v18H15zM20 15v-5M28 15v-5M20 38v-5M28 38v-5M15 20h-5M15 28h-5M38 20h-5M38 28h-5" />,
    txt("</>", 18),
    <path key="bolt" {...S} d="M27 8L13 27h10l-2 13 14-19H25z" />,
    txt("01", 20),
  ],
  values: [heart, star, <path key="sun" {...S} d="M24 17m-7 7a7 7 0 1 0 14 0a7 7 0 1 0-14 0M24 8v4M24 36v4M8 24h4M36 24h4M12.7 12.7l2.8 2.8M32.5 32.5l2.8 2.8M12.7 35.3l2.8-2.8M32.5 15.5l2.8-2.8" />, moon],
  early: [star, moon, heart, <path key="cloud" {...S} d="M14 34h21a7 7 0 0 0 0-14 10 10 0 0 0-19-2 8 8 0 0 0-2 16z" />, txt("ABC", 18), txt("123", 18)],
};

/** Posiciones fijas (en %) para que el fondo sea estable entre renders. */
const SPOTS: Array<[x: number, y: number, size: number, delay: number]> = [
  [4, 14, 54, 0],
  [14, 72, 44, 3],
  [26, 34, 36, 6],
  [37, 86, 50, 2],
  [52, 8, 40, 5],
  [61, 58, 58, 1],
  [72, 24, 38, 4],
  [83, 80, 46, 7],
  [92, 42, 52, 3],
  [46, 44, 32, 8],
  [8, 46, 34, 9],
  [88, 10, 36, 6],
];

export function StageBackdrop({ motif }: { motif: QuizMotif }) {
  const glyphs = GLYPHS[motif];
  return (
    <div className="quiz-backdrop" aria-hidden>
      {SPOTS.map(([x, y, size, delay], i) => (
        <svg
          key={i}
          viewBox="0 0 48 48"
          width={size}
          height={size}
          className="quiz-backdrop__glyph"
          style={{ left: `${x}%`, top: `${y}%`, animationDelay: `-${delay * 1.7}s` } as React.CSSProperties}
        >
          {glyphs[i % glyphs.length]}
        </svg>
      ))}
    </div>
  );
}

/** Cohete que avanza sobre la barra de progreso (posición = pregunta actual). */
export function ProgressRocket({ position }: { position: number }) {
  return (
    <span className="quiz-rocket" style={{ left: `${Math.min(100, Math.max(0, position * 100))}%` }} aria-hidden>
      <svg viewBox="0 0 40 40" width="30" height="30">
        <g className="quiz-rocket__flame">
          <path d="M14 27c-3 3-4 8-4 8s5-1 8-4z" fill="#FFC93C" />
          <path d="M14 27c-1.6 1.6-2.2 4.4-2.2 4.4s2.8-.6 4.4-2.2z" fill="#FF7A5C" />
        </g>
        <path d="M30 6c-8 0-15 7-17 15l6 6c8-2 15-9 15-17V6z" fill="#fff" />
        <path d="M13 21l-5 1 3-6h6zM19 27l-1 5 6-3v-6z" fill="var(--quiz-accent, #303296)" />
        <circle cx="25" cy="15" r="3.4" fill="var(--quiz-accent, #303296)" stroke="#fff" strokeWidth="1.6" />
      </svg>
    </span>
  );
}

/** Sello animado al alcanzar un hito (mitad, todo respondido). */
export function MilestoneBadge({ text }: { text: string }) {
  return (
    <div className="quiz-milestone" role="status">
      <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden className="quiz-milestone__star">
        <path d="M24 4l5.9 12.2 13.4 1.9-9.7 9.3 2.3 13.3L24 34.4l-11.9 6.3 2.3-13.3-9.7-9.3 13.4-1.9z" fill="#FFC93C" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <span>{text}</span>
    </div>
  );
}

/**
 * Cinta superior de la tarjeta de la pregunta: amarillo institucional con los
 * dibujos de la materia en blanco.
 */
export function QuestionRibbon({ motif }: { motif: QuizMotif }) {
  const glyphs = GLYPHS[motif];
  return (
    <div className="quiz-ribbon" aria-hidden>
      {Array.from({ length: 14 }, (_, i) => (
        <svg key={i} viewBox="0 0 48 48" className="quiz-ribbon__glyph" style={{ "--i": i } as React.CSSProperties}>
          {glyphs[i % glyphs.length]}
        </svg>
      ))}
    </div>
  );
}

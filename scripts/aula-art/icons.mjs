/**
 * Biblioteca de íconos "doodle" dibujados a mano para el arte del Aula Virtual.
 * Cada ícono se dibuja en una caja de 100×100 centrada en (50, 50) y devuelve
 * SVG interno. El grupo contenedor fija el contorno (`stroke`) y su grosor.
 *
 * `c.f(nombre)` devuelve un color de relleno de la paleta doodle (ajustado si
 * se parece demasiado al fondo) y `c.o` es el color del contorno.
 */

export const PALETTE = {
  red: "#EE4B4B",
  orange: "#FF9F1C",
  yellow: "#FFD23F",
  green: "#5CC861",
  sky: "#5BC0EB",
  blue: "#3A7BFF",
  purple: "#9B7BEA",
  pink: "#FF8FAB",
  white: "#FFFFFF",
  cream: "#FFF1D0",
  brown: "#B5835A",
  grey: "#C9D2DE",
  teal: "#2EC4B6",
};

/** Alternativas si el color se confunde con el fondo. */
export const ALT = {
  red: "pink",
  orange: "yellow",
  yellow: "white",
  green: "teal",
  sky: "white",
  blue: "purple",
  purple: "blue",
  pink: "white",
  white: "cream",
  cream: "white",
  brown: "orange",
  grey: "white",
  teal: "green",
};

export function starPath(cx, cy, R, r, n = 5, rot = -90) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const rad = ((rot + (i * 180) / n) * Math.PI) / 180;
    const rr = i % 2 === 0 ? R : r;
    pts.push(`${(cx + rr * Math.cos(rad)).toFixed(1)} ${(cy + rr * Math.sin(rad)).toFixed(1)}`);
  }
  return `M${pts.join(" L")} Z`;
}

function gearPath(cx, cy, R, r, teeth) {
  const pts = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const seq = [
      [r, a - step * 0.5],
      [r, a - step * 0.28],
      [R, a - step * 0.18],
      [R, a + step * 0.18],
      [r, a + step * 0.28],
    ];
    for (const [rr, aa] of seq) pts.push(`${(cx + rr * Math.cos(aa)).toFixed(1)} ${(cy + rr * Math.sin(aa)).toFixed(1)}`);
  }
  return `M${pts.join(" L")} Z`;
}

/* Trazos de números y letras manuscritas (caja 100×100). */
export const GLYPHS = {
  "0": "M50 20 C30 20 32 80 50 80 C68 80 70 20 50 20 Z",
  "1": "M38 34 L54 20 V80",
  "2": "M34 34 C34 16 66 16 66 34 C66 50 42 62 34 80 H68",
  "3": "M34 26 C44 14 66 18 64 34 C62 46 50 48 46 48 C58 48 68 56 66 68 C64 84 40 86 32 74",
  "4": "M58 80 V20 L30 62 H72",
  "5": "M66 20 H38 L34 46 C46 40 66 42 66 60 C66 80 42 84 32 74",
  "6": "M62 22 C44 16 32 38 34 60 C36 82 66 82 66 62 C66 44 40 44 34 58",
  "7": "M32 20 H68 L44 80",
  "8": "M50 48 C30 46 32 20 50 20 C68 20 70 46 50 48 C26 50 30 80 50 80 C70 80 74 50 50 48 Z",
  "9": "M66 40 C66 18 34 18 34 38 C34 56 62 56 66 40 C66 60 60 80 40 80",
  "+": "M50 28 V72 M28 50 H72",
  "x": "M32 32 L68 68 M68 32 L32 68",
  "=": "M28 40 H72 M28 60 H72",
  "-": "M28 50 H72",
  "%": "M30 76 L70 24 M36 30 m-6 0 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 M64 70 m-6 0 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0",
  A: "M30 80 L50 20 L70 80 M37 60 H63",
  B: "M34 80 V20 H52 C68 20 68 48 52 48 H34 M52 48 C72 48 72 80 52 80 H34",
  C: "M68 30 C58 16 32 18 32 50 C32 82 58 84 68 70",
  H: "M32 20 V80 M68 20 V80 M32 50 H68",
  i: "M50 44 V80 M50 26 V27",
  "?": "M36 32 C36 14 66 14 64 32 C62 46 50 46 50 60 M50 77 V78",
  "!": "M50 20 V60 M50 77 V78",
  a: "M64 50 C60 40 36 40 36 60 C36 80 62 80 64 64 M64 44 V80",
  b: "M36 18 V80 M36 62 C36 44 66 42 66 62 C66 82 36 82 36 66",
  c: "M64 48 C54 40 36 44 36 62 C36 80 56 82 64 74",
  "<": "M62 26 L36 50 L62 74",
  ">": "M38 26 L64 50 L38 74",
  "/": "M60 22 L40 78",
};

/** Número o letra "rellena" con contorno, como un rotulador. */
function glyph(c, ch, color) {
  const d = GLYPHS[ch];
  return `<path d="${d}" fill="none" stroke="${c.o}" stroke-width="13"/><path d="${d}" fill="none" stroke="${color}" stroke-width="6.5"/>`;
}

const cloudD = "M24 70 C10 70 10 50 24 50 C24 34 46 30 52 42 C58 30 80 32 78 50 C92 50 92 70 78 70 Z";

/** Íconos: (c) => svg interno en caja 100×100. */
export const ICONS = {
  globe: (c) => `
    <path d="M30 90 C30 82 70 82 70 90 Z" fill="${c.f("green")}"/>
    <path d="M50 83 V75"/>
    <path d="M20 26 C6 52 22 80 52 77 C66 76 76 68 80 58" fill="none"/>
    <circle cx="48" cy="45" r="27" fill="${c.f("sky")}"/>
    <path d="M30 36 C36 26 50 26 52 34 C54 42 44 42 44 50 C40 54 32 50 30 44 C28 40 28 38 30 36 Z" fill="${c.f("green")}"/>
    <path d="M56 50 C64 46 72 50 72 56 C68 64 62 68 58 66 C54 60 54 54 56 50 Z" fill="${c.f("green")}"/>
    <path d="M52 22 C58 22 62 26 60 30" fill="none"/>`,

  pencil: (c) => `<g transform="rotate(-40 50 50)">
    <path d="M8 40 H20 V60 H8 C4 60 3 56 3 50 C3 44 4 40 8 40 Z" fill="${c.f("pink")}"/>
    <rect x="18" y="40" width="10" height="20" fill="${c.f("grey")}"/>
    <rect x="28" y="40" width="44" height="20" fill="${c.f("yellow")}"/>
    <path d="M28 46.7 H72 M28 53.3 H72" fill="none"/>
    <path d="M72 40 L94 50 L72 60 Z" fill="${c.f("cream")}"/>
    <path d="M87 46.8 L94 50 L87 53.2 Z" fill="${c.o}"/></g>`,

  leaf: (c) => `
    <path d="M16 84 C14 44 44 18 86 14 C88 54 62 84 16 84 Z" fill="${c.f("green")}"/>
    <path d="M16 84 L64 36 M34 66 L34 50 M34 66 L52 66 M48 52 L48 38 M48 52 L62 52" fill="none"/>`,

  apple: (c) => `
    <path d="M50 32 C38 22 14 26 14 52 C14 74 32 92 42 88 C46 86 48 85 50 85 C52 85 54 86 58 88 C68 92 86 74 86 52 C86 26 62 22 50 32 Z" fill="${c.f("red")}"/>
    <path d="M50 32 C50 24 52 18 56 12" fill="none"/>
    <path d="M54 22 C60 12 72 12 78 15 C72 24 62 26 54 22 Z" fill="${c.f("green")}"/>
    <path d="M26 48 C26 42 30 38 34 37" fill="none" stroke="#FFFFFF" stroke-width="3.5"/>`,

  magnifier: (c) => `
    <path d="M60 60 L84 84" stroke="${c.o}" stroke-width="15"/>
    <path d="M60 60 L84 84" stroke="${c.f("blue")}" stroke-width="8"/>
    <circle cx="42" cy="42" r="25" fill="${c.f("sky")}" fill-opacity="0.55"/>
    <circle cx="42" cy="42" r="25" fill="none" stroke-width="6" stroke="${c.f("blue")}"/>
    <circle cx="42" cy="42" r="28" fill="none"/><circle cx="42" cy="42" r="22" fill="none"/>
    <path d="M30 36 C32 30 36 28 40 27" fill="none" stroke="#FFFFFF" stroke-width="3.5"/>`,

  rainbow: (c) => `
    <path d="M8 72 A42 42 0 0 1 92 72" fill="none" stroke="${c.o}" stroke-width="30"/>
    <path d="M12 72 A38 38 0 0 1 88 72" fill="none" stroke="${c.f("red")}" stroke-width="7"/>
    <path d="M19 72 A31 31 0 0 1 81 72" fill="none" stroke="${c.f("orange")}" stroke-width="7"/>
    <path d="M26 72 A24 24 0 0 1 74 72" fill="none" stroke="${c.f("yellow")}" stroke-width="7"/>
    <path d="M33 72 A17 17 0 0 1 67 72" fill="none" stroke="${c.f("green")}" stroke-width="7"/>
    <g transform="translate(-14 32) scale(0.45)"><path d="${cloudD}" fill="#FFFFFF"/></g>
    <g transform="translate(68 32) scale(0.45)"><path d="${cloudD}" fill="#FFFFFF"/></g>`,

  cloud: (c) => `<path d="${cloudD}" fill="${c.f("white")}"/><path d="M34 52 C34 46 38 42 44 42" fill="none"/>`,

  star: (c) => `<path d="${starPath(50, 52, 40, 17)}" fill="${c.f("yellow")}"/>`,

  sun: (c) => `
    <g fill="none">${Array.from({ length: 10 }, (_, i) => {
      const a = (i * 36 * Math.PI) / 180;
      return `<path d="M${(50 + 30 * Math.cos(a)).toFixed(1)} ${(50 + 30 * Math.sin(a)).toFixed(1)} L${(50 + 44 * Math.cos(a)).toFixed(1)} ${(50 + 44 * Math.sin(a)).toFixed(1)}"/>`;
    }).join("")}</g>
    <circle cx="50" cy="50" r="22" fill="${c.f("yellow")}"/>
    <path d="M41 54 C45 60 55 60 59 54" fill="none"/><circle cx="43" cy="45" r="1.6" fill="${c.o}"/><circle cx="57" cy="45" r="1.6" fill="${c.o}"/>`,

  moon: (c) => `<path d="M62 14 C38 18 26 42 34 64 C42 84 66 92 84 80 C58 80 44 58 48 40 C50 30 56 20 62 14 Z" fill="${c.f("yellow")}"/>
    <circle cx="52" cy="66" r="3" fill="none"/><circle cx="44" cy="50" r="2" fill="none"/>`,

  backpack: (c) => `
    <path d="M34 22 C34 10 66 10 66 22" fill="none"/>
    <rect x="22" y="22" width="56" height="68" rx="16" fill="${c.f("red")}"/>
    <path d="M22 46 C22 34 78 34 78 46" fill="none"/>
    <rect x="32" y="56" width="36" height="24" rx="6" fill="${c.f("red")}"/>
    <path d="M32 64 H68" fill="none"/>
    <rect x="66" y="8" width="8" height="26" fill="${c.f("yellow")}" transform="rotate(14 70 20)"/>`,

  book: (c) => `
    <path d="M6 28 V84 C22 80 40 80 50 88 C60 80 78 80 94 84 V28" fill="${c.f("blue")}"/>
    <path d="M50 30 C40 22 22 22 12 26 V78 C22 74 40 74 50 82 Z" fill="#FFFFFF"/>
    <path d="M50 30 C60 22 78 22 88 26 V78 C78 74 60 74 50 82 Z" fill="#FFFFFF"/>
    <path d="M20 38 C28 35 36 35 42 38 M20 48 C28 45 36 45 42 48 M20 58 C28 55 36 55 42 58 M58 38 C64 35 72 35 80 38 M58 48 C64 45 72 45 80 48" fill="none" stroke-width="2.4"/>`,

  ruler: (c) => `<g transform="rotate(-30 50 50)">
    <rect x="6" y="36" width="88" height="28" rx="3" fill="${c.f("yellow")}"/>
    <path d="M16 36 V48 M26 36 V44 M36 36 V48 M46 36 V44 M56 36 V48 M66 36 V44 M76 36 V48 M86 36 V44" fill="none" stroke-width="2.4"/></g>`,

  setSquare: (c) => `<path d="M14 86 L14 14 L86 86 Z M26 74 L26 44 L56 74 Z" fill="${c.f("sky")}" fill-rule="evenodd"/>
    <path d="M14 28 H20 M14 42 H20 M14 56 H20 M14 70 H20" fill="none" stroke-width="2.4"/>`,

  calculator: (c) => `
    <rect x="22" y="10" width="56" height="80" rx="10" fill="${c.f("orange")}"/>
    <rect x="30" y="18" width="40" height="18" rx="3" fill="${c.f("cream")}"/>
    <path d="M58 23 V31" fill="none" stroke-width="2.4"/>
    ${[0, 1, 2].map((r) => [0, 1, 2].map((k) => `<rect x="${30 + k * 14}" y="${44 + r * 14}" width="10" height="9" rx="2.5" fill="#FFFFFF"/>`).join("")).join("")}`,

  abacus: (c) => `
    <rect x="12" y="14" width="76" height="72" rx="6" fill="none" stroke-width="7" stroke="${c.f("brown")}"/>
    <rect x="12" y="14" width="76" height="72" rx="6" fill="none"/><rect x="19" y="21" width="62" height="58" rx="2" fill="none"/>
    <path d="M19 36 H81 M19 52 H81 M19 68 H81" fill="none"/>
    ${[
      [28, 36, "red"], [38, 36, "red"], [62, 36, "red"],
      [28, 52, "sky"], [52, 52, "sky"], [62, 52, "sky"], [72, 52, "sky"],
      [38, 68, "green"], [48, 68, "green"], [72, 68, "green"],
    ].map(([x, y, k]) => `<circle cx="${x}" cy="${y}" r="5" fill="${c.f(k)}"/>`).join("")}`,

  compass: (c) => `
    <path d="M50 22 L26 86 M50 22 L74 86" fill="none" stroke="${c.o}" stroke-width="11"/>
    <path d="M50 22 L26 86 M50 22 L74 86" fill="none" stroke="${c.f("grey")}" stroke-width="5"/>
    <path d="M74 86 L77 92" fill="none"/><path d="M24 80 L22 90 L30 84 Z" fill="${c.f("yellow")}"/>
    <circle cx="50" cy="22" r="9" fill="${c.f("red")}"/><path d="M50 13 V4" fill="none"/>
    <path d="M18 94 C34 98 66 98 84 94" fill="none" stroke-dasharray="4 5"/>`,

  shapes: (c) => `
    <rect x="50" y="46" width="38" height="38" rx="4" fill="${c.f("blue")}" transform="rotate(8 69 65)"/>
    <path d="M30 14 L54 54 L6 54 Z" fill="${c.f("yellow")}"/>
    <circle cx="32" cy="72" r="18" fill="${c.f("red")}"/>`,

  blocks: (c) => `
    <rect x="10" y="52" width="38" height="38" rx="4" fill="${c.f("red")}"/>
    <rect x="52" y="52" width="38" height="38" rx="4" fill="${c.f("sky")}"/>
    <rect x="31" y="12" width="38" height="38" rx="4" fill="${c.f("yellow")}" transform="rotate(-6 50 31)"/>
    <path d="M22 80 L29 62 L36 80 M24.5 74 H33.5" fill="none" stroke-width="3"/>
    <circle cx="71" cy="71" r="9" fill="none"/>
    <path d="M44 22 L50 18 V42" fill="none" stroke-width="3" transform="rotate(-6 50 31)"/>`,

  puzzle: (c) => `<path d="M20 26 H38 C34 12 60 12 56 26 H74 V44 C88 40 88 66 74 62 V80 H56 C60 68 34 68 38 80 H20 V62 C32 66 32 40 20 44 Z" fill="${c.f("purple")}"/>
    <path d="M30 34 C32 32 36 32 38 33" fill="none" stroke="#FFFFFF" stroke-width="3"/>`,

  flask: (c) => `
    <path d="M44 16 V40 L20 80 C18 86 22 90 28 90 H72 C78 90 82 86 80 80 L56 40 V16" fill="#FFFFFF"/>
    <path d="M30 64 H70 L80 80 C82 86 78 90 72 90 H28 C22 90 18 86 20 80 Z" fill="${c.f("green")}"/>
    <path d="M40 14 H60" fill="none" stroke-width="5"/>
    <circle cx="42" cy="76" r="4" fill="#FFFFFF"/><circle cx="56" cy="80" r="3" fill="#FFFFFF"/><circle cx="50" cy="50" r="3" fill="none"/><circle cx="54" cy="30" r="2.4" fill="none"/>`,

  testTube: (c) => `<g transform="rotate(25 50 50)">
    <path d="M38 10 V78 C38 94 62 94 62 78 V10" fill="#FFFFFF"/>
    <path d="M38 50 H62 V78 C62 94 38 94 38 78 Z" fill="${c.f("pink")}"/>
    <path d="M32 10 H68" fill="none" stroke-width="5"/>
    <circle cx="47" cy="66" r="3.5" fill="#FFFFFF"/><circle cx="54" cy="78" r="2.5" fill="#FFFFFF"/>
    <circle cx="50" cy="36" r="2.4" fill="none"/></g>`,

  atom: (c) => `
    <ellipse cx="50" cy="50" rx="42" ry="15" fill="none" stroke="${c.f("sky")}" stroke-width="6"/>
    <ellipse cx="50" cy="50" rx="42" ry="15" fill="none" transform="rotate(60 50 50)" stroke="${c.f("purple")}" stroke-width="6"/>
    <ellipse cx="50" cy="50" rx="42" ry="15" fill="none" transform="rotate(-60 50 50)" stroke="${c.f("pink")}" stroke-width="6"/>
    <ellipse cx="50" cy="50" rx="45" ry="18" fill="none"/>
    <ellipse cx="50" cy="50" rx="45" ry="18" fill="none" transform="rotate(60 50 50)"/>
    <ellipse cx="50" cy="50" rx="45" ry="18" fill="none" transform="rotate(-60 50 50)"/>
    <circle cx="50" cy="50" r="10" fill="${c.f("red")}"/>`,

  microscope: (c) => `
    <path d="M18 90 H80" fill="none"/>
    <rect x="24" y="80" width="52" height="10" rx="3" fill="${c.f("grey")}"/>
    <path d="M66 80 C80 70 80 46 62 40" fill="none" stroke="${c.o}" stroke-width="11"/>
    <path d="M66 80 C80 70 80 46 62 40" fill="none" stroke="${c.f("blue")}" stroke-width="5"/>
    <rect x="30" y="62" width="34" height="6" rx="2" fill="${c.f("grey")}"/>
    <rect x="36" y="10" width="16" height="44" rx="4" fill="${c.f("blue")}" transform="rotate(-20 44 32)"/>
    <rect x="44" y="48" width="10" height="12" rx="2" fill="${c.f("grey")}" transform="rotate(-20 49 54)"/>
    <rect x="30" y="4" width="18" height="8" rx="2" fill="${c.f("grey")}" transform="rotate(-20 39 8)"/>`,

  magnet: (c) => `
    <path d="M22 18 H42 V54 C42 66 58 66 58 54 V18 H78 V54 C78 92 22 92 22 54 Z" fill="${c.f("red")}"/>
    <rect x="22" y="18" width="20" height="14" fill="${c.f("grey")}"/><rect x="58" y="18" width="20" height="14" fill="${c.f("grey")}"/>
    <path d="M16 8 L10 2 M32 6 V0 M68 6 V0 M84 8 L90 2" fill="none"/>`,

  bulb: (c) => `
    <path d="M36 66 C36 56 22 50 22 34 C22 18 36 8 50 8 C64 8 78 18 78 34 C78 50 64 56 64 66 Z" fill="${c.f("yellow")}"/>
    <rect x="36" y="66" width="28" height="16" rx="3" fill="${c.f("grey")}"/>
    <path d="M36 72 H64 M36 77 H64" fill="none" stroke-width="2.4"/>
    <path d="M44 82 C44 90 56 90 56 82" fill="${c.f("grey")}"/>
    <path d="M44 58 V48 C44 40 56 40 56 48 V58" fill="none" stroke-width="2.6"/>
    <path d="M32 30 C32 24 36 20 40 18" fill="none" stroke="#FFFFFF" stroke-width="3.5"/>`,

  gear: (c) => `<path d="${gearPath(50, 50, 44, 34, 9)}" fill="${c.f("grey")}"/><circle cx="50" cy="50" r="14" fill="${c.f("orange")}"/><circle cx="50" cy="50" r="5" fill="${c.o}"/>`,

  rocket: (c) => `<g transform="rotate(35 50 50)">
    <path d="M38 70 C30 74 28 84 30 92 L42 80 Z" fill="${c.f("red")}"/>
    <path d="M62 70 C70 74 72 84 70 92 L58 80 Z" fill="${c.f("red")}"/>
    <path d="M50 4 C66 16 68 46 62 80 H38 C32 46 34 16 50 4 Z" fill="#FFFFFF"/>
    <path d="M42 18 C46 12 54 12 58 18 Z" fill="${c.f("red")}"/>
    <circle cx="50" cy="40" r="9" fill="${c.f("sky")}"/>
    <path d="M42 80 C42 90 46 96 50 100 C54 96 58 90 58 80 Z" fill="${c.f("orange")}"/></g>`,

  planet: (c) => `
    <path d="M10 64 C2 74 34 74 62 62 C80 54 98 40 92 34" fill="none" stroke="${c.f("yellow")}" stroke-width="6"/>
    <circle cx="50" cy="50" r="27" fill="${c.f("purple")}"/>
    <path d="M30 40 C40 36 50 38 58 34 M28 56 C38 52 56 56 72 50" fill="none" stroke-width="2.6"/>
    <path d="M12 60 C2 72 30 74 58 64 C78 56 100 40 90 32 C86 30 80 30 76 31" fill="none"/>`,

  butterfly: (c) => `
    <path d="M48 46 C36 18 6 16 10 36 C12 50 30 54 48 50 Z" fill="${c.f("orange")}"/>
    <path d="M52 46 C64 18 94 16 90 36 C88 50 70 54 52 50 Z" fill="${c.f("orange")}"/>
    <path d="M48 54 C30 56 16 70 26 80 C34 86 46 72 48 58 Z" fill="${c.f("yellow")}"/>
    <path d="M52 54 C70 56 84 70 74 80 C66 86 54 72 52 58 Z" fill="${c.f("yellow")}"/>
    <ellipse cx="50" cy="54" rx="5" ry="22" fill="${c.f("brown")}"/>
    <path d="M48 34 C44 22 40 18 36 16 M52 34 C56 22 60 18 64 16" fill="none"/>
    <circle cx="24" cy="34" r="4" fill="#FFFFFF"/><circle cx="76" cy="34" r="4" fill="#FFFFFF"/>`,

  flower: (c) => `
    <path d="M50 56 V94" fill="none" stroke="${c.o}" stroke-width="9"/><path d="M50 56 V94" fill="none" stroke="${c.f("green")}" stroke-width="4"/>
    <path d="M50 84 C58 72 70 70 76 72 C72 82 62 86 50 84 Z" fill="${c.f("green")}"/>
    ${[0, 60, 120, 180, 240, 300].map((a) => `<ellipse cx="50" cy="20" rx="11" ry="16" fill="${c.f("pink")}" transform="rotate(${a} 50 38)"/>`).join("")}
    <circle cx="50" cy="38" r="12" fill="${c.f("yellow")}"/>`,

  tree: (c) => `
    <path d="M44 92 V60 H56 V92 Z" fill="${c.f("brown")}"/>
    <path d="M26 64 C8 64 8 40 24 38 C20 20 42 8 52 18 C62 6 86 16 80 36 C96 40 92 66 74 64 Z" fill="${c.f("green")}"/>
    <circle cx="38" cy="40" r="4" fill="${c.f("red")}"/><circle cx="62" cy="30" r="4" fill="${c.f("red")}"/><circle cx="68" cy="52" r="4" fill="${c.f("red")}"/>`,

  mountain: (c) => `
    <path d="M4 86 L36 30 L54 58 L68 40 L96 86 Z" fill="${c.f("green")}"/>
    <path d="M28 44 L36 30 L44 44 L39 41 L36 46 L32 41 Z" fill="#FFFFFF"/>
    <path d="M62 48 L68 40 L74 48 L70 46 L68 50 Z" fill="#FFFFFF"/>
    <circle cx="80" cy="18" r="9" fill="${c.f("yellow")}"/>`,

  map: (c) => `
    <path d="M8 22 L36 12 L64 22 L92 12 V78 L64 88 L36 78 L8 88 Z" fill="${c.f("cream")}"/>
    <path d="M36 12 V78 M64 22 V88" fill="none" stroke-width="2.4"/>
    <path d="M18 70 C28 60 30 44 46 46 C60 48 56 32 72 34" fill="none" stroke="${c.f("red")}" stroke-dasharray="5 5" stroke-width="3.5"/>
    <path d="M74 26 L84 36 M84 26 L74 36" fill="none" stroke="${c.f("red")}" stroke-width="5"/>`,

  hourglass: (c) => `
    <rect x="18" y="8" width="64" height="10" rx="3" fill="${c.f("brown")}"/>
    <rect x="18" y="82" width="64" height="10" rx="3" fill="${c.f("brown")}"/>
    <path d="M28 18 C28 40 46 44 46 50 C46 56 28 60 28 82 H72 C72 60 54 56 54 50 C54 44 72 40 72 18 Z" fill="#FFFFFF"/>
    <path d="M36 30 H64 C62 38 52 42 50 48 C48 42 38 38 36 30 Z" fill="${c.f("yellow")}"/>
    <path d="M30 80 C34 68 44 64 50 62 C56 64 66 68 70 80 Z" fill="${c.f("yellow")}"/>`,

  scroll: (c) => `
    <path d="M22 20 H80 V76 C80 84 74 88 68 88 H22 Z" fill="${c.f("cream")}"/>
    <path d="M22 20 C14 20 12 30 18 32 H28" fill="${c.f("cream")}"/>
    <path d="M58 88 C66 88 70 82 68 76 H84" fill="none"/>
    <path d="M34 36 H70 M34 48 H66 M34 60 H70 M34 72 H56" fill="none" stroke-width="2.6"/>`,

  quill: (c) => `
    <path d="M18 92 L66 24" fill="none"/>
    <path d="M86 6 C58 10 36 34 34 70 C56 62 80 42 86 6 Z" fill="${c.f("purple")}"/>
    <path d="M40 62 L80 14" fill="none" stroke-width="2.4"/>
    <path d="M10 82 H34 V96 H10 Z" fill="${c.f("blue")}"/>`,

  bubble: (c) => `
    <path d="M14 18 H86 C92 18 94 22 94 28 V62 C94 68 92 72 86 72 H42 L22 90 L26 72 H14 C8 72 6 68 6 62 V28 C6 22 8 18 14 18 Z" fill="#FFFFFF"/>
    <g transform="translate(14 20) scale(0.5)">${glyph(c, "H", c.f("red"))}</g>
    <g transform="translate(36 20) scale(0.5)">${glyph(c, "i", c.f("blue"))}</g>
    <g transform="translate(52 20) scale(0.5)">${glyph(c, "!", c.f("orange"))}</g>`,

  bubbleAbc: (c) => `
    <path d="M14 18 H86 C92 18 94 22 94 28 V62 C94 68 92 72 86 72 H74 L78 90 L58 72 H14 C8 72 6 68 6 62 V28 C6 22 8 18 14 18 Z" fill="#FFFFFF"/>
    <g transform="translate(8 20) scale(0.5)">${glyph(c, "A", c.f("red"))}</g>
    <g transform="translate(34 20) scale(0.5)">${glyph(c, "B", c.f("green"))}</g>
    <g transform="translate(60 20) scale(0.5)">${glyph(c, "C", c.f("blue"))}</g>`,

  note: (c) => `
    <path d="M34 76 V22 L82 12 V66" fill="none" stroke-width="5"/>
    <path d="M34 34 L82 24" fill="none" stroke-width="7"/>
    <ellipse cx="24" cy="78" rx="13" ry="10" fill="${c.f("purple")}" transform="rotate(-20 24 78)"/>
    <ellipse cx="72" cy="68" rx="13" ry="10" fill="${c.f("purple")}" transform="rotate(-20 72 68)"/>`,

  palette: (c) => `
    <path d="M50 10 C22 10 6 30 8 52 C10 74 28 90 50 90 C60 90 62 82 58 76 C54 70 58 64 66 64 H78 C88 64 94 56 92 46 C88 24 72 10 50 10 Z" fill="${c.f("cream")}"/>
    <circle cx="30" cy="36" r="7" fill="${c.f("red")}"/><circle cx="52" cy="26" r="7" fill="${c.f("blue")}"/>
    <circle cx="74" cy="38" r="7" fill="${c.f("green")}"/><circle cx="28" cy="60" r="7" fill="${c.f("yellow")}"/>
    <circle cx="44" cy="76" r="5" fill="none"/>`,

  brush: (c) => `<g transform="rotate(40 50 50)">
    <rect x="44" y="40" width="12" height="56" rx="6" fill="${c.f("brown")}"/>
    <rect x="42" y="28" width="16" height="14" fill="${c.f("grey")}"/>
    <path d="M42 28 C40 16 46 6 50 2 C54 6 60 16 58 28 Z" fill="${c.f("pink")}"/></g>`,

  crayon: (c) => `<g transform="rotate(-35 50 50)">
    <path d="M14 38 H72 V62 H14 C10 62 8 58 8 50 C8 42 10 38 14 38 Z" fill="${c.f("blue")}"/>
    <path d="M24 38 L30 50 L24 62 M58 38 L64 50 L58 62" fill="none" stroke="#FFFFFF" stroke-width="3"/>
    <path d="M72 40 L92 50 L72 60 Z" fill="${c.f("blue")}"/></g>`,

  scissors: (c) => `
    <path d="M42 58 L84 14 M58 58 L16 14" fill="none" stroke="${c.o}" stroke-width="11"/>
    <path d="M42 58 L84 14 M58 58 L16 14" fill="none" stroke="${c.f("grey")}" stroke-width="5"/>
    <circle cx="32" cy="74" r="13" fill="${c.f("red")}"/><circle cx="32" cy="74" r="6" fill="#FFFFFF"/>
    <circle cx="68" cy="74" r="13" fill="${c.f("red")}"/><circle cx="68" cy="74" r="6" fill="#FFFFFF"/>
    <circle cx="50" cy="48" r="3" fill="${c.o}"/>`,

  guitar: (c) => `<g transform="rotate(35 50 50)">
    <rect x="45" y="2" width="10" height="44" fill="${c.f("brown")}"/>
    <rect x="42" y="0" width="16" height="10" rx="2" fill="${c.f("brown")}"/>
    <path d="M50 38 C36 38 34 50 38 56 C26 60 26 92 50 94 C74 92 74 60 62 56 C66 50 64 38 50 38 Z" fill="${c.f("orange")}"/>
    <circle cx="50" cy="64" r="7" fill="${c.o}"/><rect x="42" y="80" width="16" height="4" fill="${c.o}"/></g>`,

  drum: (c) => `
    <path d="M16 36 V72 C16 84 84 84 84 72 V36" fill="${c.f("red")}"/>
    <path d="M16 40 L34 76 L50 40 L66 76 L84 40" fill="none" stroke="#FFFFFF" stroke-width="3"/>
    <ellipse cx="50" cy="36" rx="34" ry="11" fill="#FFFFFF"/>
    <path d="M26 6 L46 30 M80 4 L56 30" fill="none" stroke="${c.o}" stroke-width="7"/>
    <circle cx="25" cy="5" r="5" fill="${c.f("yellow")}"/><circle cx="81" cy="3" r="5" fill="${c.f("yellow")}"/>`,

  ball: (c) => `
    <circle cx="50" cy="50" r="40" fill="#FFFFFF"/>
    <path d="${starPath(50, 50, 13, 13, 5)}" fill="${c.o}"/>
    <path d="M50 37 V14 M62 46 L84 38 M58 61 L70 80 M42 61 L30 80 M38 46 L16 38" fill="none"/>
    <path d="M40 12 L50 14 L60 12 M86 34 L84 38 L88 50 M74 78 L70 80 L60 88 M26 78 L30 80 L40 88 M14 34 L16 38 L12 50" fill="none"/>`,

  trophy: (c) => `
    <path d="M28 14 H72 V40 C72 54 62 62 50 62 C38 62 28 54 28 40 Z" fill="${c.f("yellow")}"/>
    <path d="M28 20 H16 C14 36 22 44 30 46 M72 20 H84 C86 36 78 44 70 46" fill="none"/>
    <path d="M44 62 H56 V74 H44 Z" fill="${c.f("yellow")}"/>
    <rect x="30" y="74" width="40" height="14" rx="3" fill="${c.f("brown")}"/>
    <path d="${starPath(50, 36, 10, 4.5)}" fill="#FFFFFF"/>`,

  medal: (c) => `
    <path d="M30 6 L44 44 H56 L70 6 H58 L50 30 L42 6 Z" fill="${c.f("red")}"/>
    <circle cx="50" cy="64" r="24" fill="${c.f("yellow")}"/>
    <circle cx="50" cy="64" r="16" fill="none" stroke-width="2.4"/>
    <path d="${starPath(50, 65, 10, 4.5)}" fill="#FFFFFF"/>`,

  whistle: (c) => `
    <path d="M14 46 H60 V36 H84 V50 H70 C76 56 76 72 66 80 C54 90 30 86 26 70 C22 60 26 54 30 54 H14 Z" fill="${c.f("sky")}"/>
    <circle cx="50" cy="66" r="7" fill="#FFFFFF"/>
    <path d="M30 54 C20 40 26 20 44 14" fill="none" stroke-dasharray="4 5"/>
    <path d="M88 26 L96 20 M90 40 H98" fill="none"/>`,

  stopwatch: (c) => `
    <rect x="42" y="4" width="16" height="10" rx="2" fill="${c.f("red")}"/>
    <path d="M50 14 V20 M76 24 L82 18" fill="none"/>
    <circle cx="50" cy="56" r="36" fill="${c.f("red")}"/>
    <circle cx="50" cy="56" r="27" fill="#FFFFFF"/>
    <path d="M50 56 V36 M50 56 L64 64" fill="none"/>
    <path d="M50 30 V33 M76 56 H73 M50 82 V79 M24 56 H27" fill="none" stroke-width="2.4"/>`,

  kite: (c) => `
    <path d="M52 4 L82 34 L52 70 L22 34 Z" fill="${c.f("red")}"/>
    <path d="M52 4 V70 M22 34 H82" fill="none" stroke-width="2.6"/>
    <path d="M52 4 L82 34 L52 34 Z" fill="${c.f("yellow")}"/>
    <path d="M52 70 C42 78 56 84 46 90 C40 94 44 98 38 100" fill="none"/>
    <path d="M44 78 L52 82 L48 74 Z M40 90 L48 94 L44 86 Z" fill="${c.f("sky")}"/>`,

  heart: (c) => `<path d="M50 88 C40 80 8 62 8 36 C8 20 20 12 32 12 C40 12 46 16 50 24 C54 16 60 12 68 12 C80 12 92 20 92 36 C92 62 60 80 50 88 Z" fill="${c.f("red")}"/>
    <path d="M22 34 C22 28 26 24 32 23" fill="none" stroke="#FFFFFF" stroke-width="3.5"/>`,

  smiley: (c) => `<circle cx="50" cy="50" r="40" fill="${c.f("yellow")}"/>
    <circle cx="36" cy="42" r="4" fill="${c.o}"/><circle cx="64" cy="42" r="4" fill="${c.o}"/>
    <path d="M30 58 C36 74 64 74 70 58" fill="none"/>
    <circle cx="26" cy="58" r="5" fill="${c.f("pink")}" stroke="none"/><circle cx="74" cy="58" r="5" fill="${c.f("pink")}" stroke="none"/>`,

  friends: (c) => `
    <path d="M10 92 C10 66 46 66 46 92 Z" fill="${c.f("sky")}"/>
    <path d="M54 92 C54 66 90 66 90 92 Z" fill="${c.f("pink")}"/>
    <circle cx="28" cy="46" r="15" fill="${c.f("cream")}"/><circle cx="72" cy="46" r="15" fill="${c.f("cream")}"/>
    <path d="M22 50 C25 55 31 55 34 50 M66 50 C69 55 75 55 78 50" fill="none" stroke-width="2.6"/>
    <path d="M40 80 C46 74 54 74 60 80" fill="none" stroke-width="5"/>
    <path d="${"M50 30 C46 24 38 26 40 32 C42 36 50 40 50 40 C50 40 58 36 60 32 C62 26 54 24 50 30 Z"}" fill="${c.f("red")}"/>`,

  dove: (c) => `
    <path d="M14 54 C24 36 46 34 58 44 C64 30 76 24 86 26 C82 30 80 36 82 42 C80 62 62 76 40 74 C30 74 20 70 8 72 C14 66 16 60 14 54 Z" fill="#FFFFFF"/>
    <path d="M40 50 C46 40 56 34 66 18 C70 34 64 52 50 58 Z" fill="${c.f("sky")}"/>
    <circle cx="76" cy="34" r="2.4" fill="${c.o}"/>
    <path d="M86 28 L96 30 L86 34" fill="${c.f("orange")}"/>
    <path d="M90 40 C84 50 76 54 70 56" fill="none"/>
    <path d="M84 46 C88 46 90 50 88 52 C84 52 82 50 84 46 Z M78 52 C82 54 82 58 80 58 C76 58 76 54 78 52 Z" fill="${c.f("green")}"/>`,

  candle: (c) => `
    <path d="M50 4 C58 14 62 22 58 30 C56 36 44 36 42 30 C38 22 42 14 50 4 Z" fill="${c.f("orange")}"/>
    <path d="M50 18 C54 24 54 28 52 30 C50 32 46 30 46 28 C46 24 48 22 50 18 Z" fill="${c.f("yellow")}"/>
    <path d="M50 34 V40" fill="none"/>
    <rect x="36" y="40" width="28" height="48" rx="4" fill="#FFFFFF"/>
    <path d="M36 50 C40 56 44 50 46 56" fill="none" stroke-width="2.4"/>
    <ellipse cx="50" cy="90" rx="24" ry="6" fill="${c.f("yellow")}"/>`,

  owl: (c) => `
    <path d="M22 26 L30 8 L40 20 C46 18 54 18 60 20 L70 8 L78 26 C88 40 88 70 74 84 C62 94 38 94 26 84 C12 70 12 40 22 26 Z" fill="${c.f("brown")}"/>
    <path d="M34 62 C34 82 66 82 66 62 C66 56 34 56 34 62 Z" fill="${c.f("cream")}"/>
    <circle cx="36" cy="40" r="13" fill="#FFFFFF"/><circle cx="64" cy="40" r="13" fill="#FFFFFF"/>
    <circle cx="38" cy="42" r="5" fill="${c.o}"/><circle cx="62" cy="42" r="5" fill="${c.o}"/>
    <path d="M46 52 L50 60 L54 52 Z" fill="${c.f("orange")}"/>
    <path d="M42 70 L46 74 L50 70 L54 74 L58 70" fill="none" stroke-width="2.4"/>`,

  laptop: (c) => `
    <rect x="16" y="16" width="68" height="48" rx="5" fill="${c.f("grey")}"/>
    <rect x="23" y="23" width="54" height="34" rx="2" fill="${c.f("blue")}"/>
    <path d="M6 72 H94 L88 84 H12 Z" fill="${c.f("grey")}"/>
    <path d="M42 34 L34 40 L42 46 M58 34 L66 40 L58 46 M53 32 L47 48" fill="none" stroke="#FFFFFF" stroke-width="3"/>
    <path d="M42 78 H58" fill="none"/>`,

  robot: (c) => `
    <path d="M50 18 V8" fill="none"/><circle cx="50" cy="7" r="5" fill="${c.f("red")}"/>
    <rect x="20" y="18" width="60" height="46" rx="10" fill="${c.f("grey")}"/>
    <rect x="12" y="32" width="8" height="16" rx="3" fill="${c.f("orange")}"/><rect x="80" y="32" width="8" height="16" rx="3" fill="${c.f("orange")}"/>
    <circle cx="36" cy="38" r="8" fill="#FFFFFF"/><circle cx="64" cy="38" r="8" fill="#FFFFFF"/>
    <circle cx="37" cy="39" r="3.4" fill="${c.o}"/><circle cx="63" cy="39" r="3.4" fill="${c.o}"/>
    <rect x="36" y="52" width="28" height="6" rx="2" fill="#FFFFFF"/>
    <path d="M43 52 V58 M50 52 V58 M57 52 V58" fill="none" stroke-width="2"/>
    <rect x="30" y="68" width="40" height="24" rx="6" fill="${c.f("sky")}"/>
    <circle cx="50" cy="80" r="4" fill="${c.f("yellow")}"/>`,

  code: (c) => `
    <rect x="8" y="14" width="84" height="72" rx="8" fill="#FFFFFF"/>
    <path d="M8 30 H92" fill="none"/>
    <circle cx="18" cy="22" r="3" fill="${c.f("red")}"/><circle cx="28" cy="22" r="3" fill="${c.f("yellow")}"/><circle cx="38" cy="22" r="3" fill="${c.f("green")}"/>
    <g transform="translate(4 32) scale(0.5)">${glyph(c, "<", c.f("purple"))}</g>
    <g transform="translate(25 32) scale(0.5)">${glyph(c, "/", c.f("blue"))}</g>
    <g transform="translate(46 32) scale(0.5)">${glyph(c, ">", c.f("purple"))}</g>`,

  chip: (c) => `
    <path d="M30 10 V22 M44 10 V22 M58 10 V22 M72 10 V22 M30 78 V90 M44 78 V90 M58 78 V90 M72 78 V90 M10 30 H22 M10 44 H22 M10 58 H22 M10 72 H22 M78 30 H90 M78 44 H90 M78 58 H90 M78 72 H90" fill="none"/>
    <rect x="22" y="22" width="56" height="56" rx="8" fill="${c.f("green")}"/>
    <rect x="36" y="36" width="28" height="28" rx="4" fill="${c.f("yellow")}"/>`,

  wifi: (c) => `
    <path d="M10 40 C34 14 66 14 90 40" fill="none" stroke="${c.o}" stroke-width="14"/><path d="M10 40 C34 14 66 14 90 40" fill="none" stroke="${c.f("blue")}" stroke-width="7"/>
    <path d="M24 54 C40 36 60 36 76 54" fill="none" stroke="${c.o}" stroke-width="14"/><path d="M24 54 C40 36 60 36 76 54" fill="none" stroke="${c.f("sky")}" stroke-width="7"/>
    <path d="M38 68 C46 60 54 60 62 68" fill="none" stroke="${c.o}" stroke-width="14"/><path d="M38 68 C46 60 54 60 62 68" fill="none" stroke="${c.f("teal")}" stroke-width="7"/>
    <circle cx="50" cy="82" r="7" fill="${c.f("red")}"/>`,

  wrench: (c) => `<g transform="rotate(45 50 50)">
    <rect x="43" y="34" width="14" height="60" rx="7" fill="${c.f("grey")}"/>
    <path d="M36 8 C26 14 26 32 40 38 H60 C74 32 74 14 64 8 V24 H36 Z" fill="${c.f("grey")}"/>
    <circle cx="50" cy="84" r="3" fill="none"/></g>`,

  hammer: (c) => `<g transform="rotate(-35 50 50)">
    <rect x="44" y="30" width="12" height="64" rx="5" fill="${c.f("brown")}"/>
    <path d="M22 12 H70 C78 12 84 18 84 28 H70 V34 H22 C16 34 16 12 22 12 Z" fill="${c.f("grey")}"/></g>`,

  balance: (c) => `
    <path d="M50 14 V84 M14 26 H86" fill="none"/>
    <path d="M32 90 C32 80 68 80 68 90 Z" fill="${c.f("brown")}"/>
    <circle cx="50" cy="14" r="5" fill="${c.f("yellow")}"/>
    <path d="M14 26 L4 56 M14 26 L24 56 M86 26 L76 56 M86 26 L96 56" fill="none" stroke-width="2.4"/>
    <path d="M2 56 H26 C26 66 2 66 2 56 Z" fill="${c.f("yellow")}"/>
    <path d="M74 56 H98 C98 66 74 66 74 56 Z" fill="${c.f("yellow")}"/>`,

  plane: (c) => `
    <path d="M6 48 L94 12 L64 88 L46 60 Z" fill="#FFFFFF"/>
    <path d="M46 60 L94 12 L36 70 Z" fill="${c.f("sky")}"/>
    <path d="M46 60 L40 80 L36 70" fill="none"/>
    <path d="M4 72 C14 78 22 76 30 70" fill="none" stroke-dasharray="4 5"/>`,

  molecule: (c) => `
    <path d="M30 30 L52 52 L80 36 M52 52 L44 82" fill="none" stroke-width="5"/>
    <circle cx="30" cy="30" r="14" fill="${c.f("red")}"/>
    <circle cx="80" cy="34" r="11" fill="${c.f("sky")}"/>
    <circle cx="52" cy="52" r="16" fill="${c.f("yellow")}"/>
    <circle cx="44" cy="82" r="11" fill="${c.f("green")}"/>
    <path d="M24 24 C26 22 28 21 30 21" fill="none" stroke="#FFFFFF" stroke-width="3"/>`,

  beaker: (c) => `
    <path d="M22 14 H78 L72 22 V86 C72 90 70 92 66 92 H30 C26 92 24 90 24 86 V22 Z" fill="#FFFFFF"/>
    <path d="M24 54 H72 V86 C72 90 70 92 66 92 H30 C26 92 24 90 24 86 Z" fill="${c.f("purple")}"/>
    <path d="M24 34 H36 M24 44 H32 M24 64 H36 M24 74 H32" fill="none" stroke-width="2.4"/>
    <circle cx="54" cy="70" r="4" fill="#FFFFFF"/><circle cx="62" cy="80" r="3" fill="#FFFFFF"/><circle cx="50" cy="42" r="3" fill="none"/>`,

  ladybug: (c) => `
    <circle cx="50" cy="24" r="12" fill="${c.o}"/>
    <path d="M44 14 C40 6 34 6 32 6 M56 14 C60 6 66 6 68 6" fill="none"/>
    <path d="M14 58 C14 36 30 26 50 26 C70 26 86 36 86 58 C86 80 70 92 50 92 C30 92 14 80 14 58 Z" fill="${c.f("red")}"/>
    <path d="M50 26 V92" fill="none"/>
    <circle cx="32" cy="48" r="6" fill="${c.o}"/><circle cx="68" cy="48" r="6" fill="${c.o}"/><circle cx="34" cy="72" r="5" fill="${c.o}"/><circle cx="66" cy="72" r="5" fill="${c.o}"/>`,

  dna: (c) => `
    <path d="M30 6 C30 30 70 30 70 50 C70 70 30 70 30 94" fill="none" stroke="${c.o}" stroke-width="12"/>
    <path d="M70 6 C70 30 30 30 30 50 C30 70 70 70 70 94" fill="none" stroke="${c.o}" stroke-width="12"/>
    <path d="M38 16 H62 M44 32 H56 M38 64 H62 M44 80 H56 M36 50 H64" fill="none" stroke-width="3"/>
    <path d="M30 6 C30 30 70 30 70 50 C70 70 30 70 30 94" fill="none" stroke="${c.f("sky")}" stroke-width="6"/>
    <path d="M70 6 C70 30 30 30 30 50 C30 70 70 70 70 94" fill="none" stroke="${c.f("pink")}" stroke-width="6"/>`,

  flag: () => `
    <path d="M22 8 V94" fill="none" stroke-width="5"/>
    <path d="M22 12 C40 4 54 20 80 12 V52 C54 60 40 44 22 52 Z" fill="#FCD116"/>
    <path d="M22 32 C40 24 54 40 80 32 V42 C54 50 40 34 22 42 Z" fill="#1F4FBF" stroke="none"/>
    <path d="M22 42 C40 34 54 50 80 42 V52 C54 60 40 44 22 52 Z" fill="#CE1126" stroke="none"/>
    <path d="M22 12 C40 4 54 20 80 12 V52 C54 60 40 44 22 52 Z" fill="none"/>`,

  house: (c) => `
    <path d="M14 48 L50 16 L86 48" fill="none"/>
    <path d="M20 44 L50 18 L80 44 Z" fill="${c.f("red")}"/>
    <rect x="24" y="44" width="52" height="44" fill="${c.f("cream")}"/>
    <rect x="42" y="62" width="16" height="26" rx="2" fill="${c.f("brown")}"/>
    <rect x="30" y="52" width="10" height="10" fill="${c.f("sky")}"/><rect x="60" y="52" width="10" height="10" fill="${c.f("sky")}"/>`,

  lightning: (c) => `<path d="M58 4 L22 54 H46 L36 96 L80 40 H54 Z" fill="${c.f("yellow")}"/>`,

  numbers123: (c) => `
    <g transform="translate(-6 -4) scale(0.55)">${glyph(c, "1", c.f("red"))}</g>
    <g transform="translate(26 22) scale(0.55)">${glyph(c, "2", c.f("blue"))}</g>
    <g transform="translate(52 -2) scale(0.55)">${glyph(c, "3", c.f("green"))}</g>`,

  abc: (c) => `
    <g transform="translate(-8 6) scale(0.55)">${glyph(c, "a", c.f("red"))}</g>
    <g transform="translate(22 -8) scale(0.55)">${glyph(c, "b", c.f("blue"))}</g>
    <g transform="translate(52 10) scale(0.55)">${glyph(c, "c", c.f("green"))}</g>`,

  thought: (c) => `
    <path d="M26 66 C8 66 8 42 24 40 C20 22 44 12 54 24 C64 10 90 18 86 38 C98 44 92 66 76 64 C70 74 52 74 46 66 Z" fill="#FFFFFF"/>
    <circle cx="22" cy="80" r="6" fill="#FFFFFF"/><circle cx="12" cy="92" r="3.5" fill="#FFFFFF"/>
    <g transform="translate(26 14) scale(0.48)">${glyph(c, "?", c.f("purple"))}</g>`,

  eye: (c) => `
    <path d="M6 50 C26 20 74 20 94 50 C74 80 26 80 6 50 Z" fill="#FFFFFF"/>
    <circle cx="50" cy="50" r="18" fill="${c.f("sky")}"/><circle cx="50" cy="50" r="8" fill="${c.o}"/>
    <circle cx="45" cy="45" r="3" fill="#FFFFFF" stroke="none"/>
    <path d="M20 26 L14 18 M36 18 L33 9 M50 16 V7 M64 18 L67 9 M80 26 L86 18" fill="none"/>`,

  hands: (c) => `
    <path d="M10 70 C24 66 32 58 40 50 C44 46 50 46 52 50 C54 54 50 58 46 62 C56 60 66 58 74 50 C78 46 84 50 82 56 C78 66 66 76 50 82 C36 88 22 86 10 84 Z" fill="${c.f("cream")}"/>
    <path d="M50 42 C46 34 38 36 40 42 C42 46 50 52 50 52 C50 52 58 46 60 42 C62 36 54 34 50 42 Z" fill="${c.f("red")}" transform="translate(0 -18)"/>`,

  sneaker: (c) => `
    <path d="M10 70 V44 C10 40 14 38 18 40 C28 46 40 46 46 36 C50 32 56 34 58 40 C62 52 76 54 88 58 C94 60 94 66 94 70 Z" fill="${c.f("red")}"/>
    <path d="M8 70 H96 V78 C96 82 92 84 88 84 H14 C10 84 8 82 8 78 Z" fill="#FFFFFF"/>
    <path d="M44 44 L52 50 M48 40 L56 46 M40 48 L48 54" fill="none" stroke="#FFFFFF" stroke-width="3"/>`,
};

/** Pequeños elementos de relleno (destellos, puntos, espirales) en caja 40×40. */
export const FILLERS = {
  sparkle: (color) => `<path d="M20 4 C21 14 26 19 36 20 C26 21 21 26 20 36 C19 26 14 21 4 20 C14 19 19 14 20 4 Z" fill="${color}"/>`,
  dot: (color) => `<circle cx="20" cy="20" r="6" fill="${color}"/>`,
  ring: () => `<circle cx="20" cy="20" r="8" fill="none"/>`,
  plus: () => `<path d="M20 8 V32 M8 20 H32" fill="none"/>`,
  squiggle: () => `<path d="M4 24 C10 12 16 12 20 22 C24 32 30 32 36 18" fill="none"/>`,
  tinyStar: (color) => `<path d="${starPath(20, 21, 16, 7)}" fill="${color}"/>`,
};

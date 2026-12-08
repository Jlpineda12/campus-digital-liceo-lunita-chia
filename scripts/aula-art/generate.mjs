#!/usr/bin/env node
/**
 * Generador de portadas ilustradas y emblemas "doodle" por materia.
 *
 *   node scripts/clean-appledouble.mjs && node scripts/aula-art/generate.mjs
 *
 * 1. Lee el catálogo `src/modules/aula/doodle-art.ts` (Node ejecuta TS borrable).
 * 2. Dibuja cada pieza en SVG (fuentes en `scripts/aula-art/svg/`).
 * 3. Convierte a WebP optimizado con `sharp` (la copia que instala Next.js) en
 *    `public/aula/banners/<slug>/` y `public/aula/emblemas/<slug>/`.
 *
 * Todo es determinista (semilla por materia y variante): volver a correrlo
 * produce los mismos archivos.
 */
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DOODLE_BANNER_SIZE,
  DOODLE_BANNER_THUMB_SIZE,
  DOODLE_SUBJECTS,
  EMBLEM_SIZE,
  EMBLEM_TIERS,
} from "../../src/modules/aula/doodle-art.ts";
import { ALT, FILLERS, GLYPHS, ICONS, PALETTE, starPath } from "./icons.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sharp = createRequire(join(ROOT, "package.json"))("sharp");
const SVG_OUT = join(ROOT, "scripts", "aula-art", "svg");
const PUBLIC_OUT = join(ROOT, "public", "aula");
const INK = "#2B2540";

/* ------------------------------------------------------------------------- */
/* Arte por materia: íconos de la portada, protagonista y emblemas.           */
/* ------------------------------------------------------------------------- */
const ART = {
  MATE: {
    icons: ["digit:1", "digit:2", "digit:3", "sym:+", "sym:x", "sym:=", "ruler", "setSquare", "calculator", "compass", "pencil", "abacus", "shapes", "digit:7", "sym:%"],
    hero: "calculator",
    emblems: ["numbers123", "setSquare", "compass"],
  },
  PCOG: {
    icons: ["blocks", "puzzle", "shapes", "numbers123", "abacus", "star", "digit:1", "digit:2", "digit:3", "eye", "rainbow", "smiley"],
    hero: "puzzle",
    emblems: ["eye", "abacus", "puzzle"],
  },
  CNAT: {
    icons: ["leaf", "microscope", "magnifier", "flask", "butterfly", "sun", "flower", "tree", "apple", "cloud", "dna", "ladybug"],
    hero: "microscope",
    emblems: ["magnifier", "leaf", "microscope"],
  },
  PEXP: {
    icons: ["butterfly", "flower", "sun", "cloud", "tree", "ladybug", "magnifier", "apple", "rainbow", "leaf"],
    hero: "rainbow",
    emblems: ["leaf", "flower", "butterfly"],
  },
  FISI: {
    icons: ["atom", "magnet", "bulb", "rocket", "planet", "lightning", "gear", "stopwatch", "star", "moon"],
    hero: "rocket",
    emblems: ["magnet", "lightning", "planet"],
  },
  QUIM: {
    icons: ["flask", "testTube", "beaker", "molecule", "atom", "bulb", "magnifier", "star"],
    hero: "flask",
    emblems: ["testTube", "beaker", "molecule"],
  },
  LENG: {
    icons: ["book", "pencil", "quill", "abc", "bubbleAbc", "scroll", "plane", "star", "heart", "glyph:A", "glyph:B", "glyph:C"],
    hero: "book",
    emblems: ["book", "quill", "bubbleAbc"],
  },
  PCOM: {
    icons: ["abc", "bubbleAbc", "book", "crayon", "star", "heart", "plane", "glyph:A", "smiley"],
    hero: "bubbleAbc",
    emblems: ["abc", "book", "star"],
  },
  INGL: {
    icons: ["bubble", "globe", "plane", "book", "flag", "glyph:A", "glyph:B", "glyph:C", "star", "pencil"],
    hero: "globe",
    emblems: ["bubble", "plane", "globe"],
  },
  SOCI: {
    icons: ["globe", "map", "compass", "hourglass", "scroll", "mountain", "flag", "house", "sun"],
    hero: "globe",
    emblems: ["map", "mountain", "hourglass"],
  },
  FILO: {
    icons: ["owl", "thought", "bulb", "book", "scroll", "moon", "star", "glyph:?", "eye"],
    hero: "owl",
    emblems: ["thought", "bulb", "owl"],
  },
  RELI: {
    icons: ["dove", "candle", "heart", "star", "sun", "cloud", "hands", "flower"],
    hero: "dove",
    emblems: ["candle", "dove", "heart"],
  },
  TECN: {
    icons: ["laptop", "robot", "code", "chip", "wifi", "bulb", "gear", "rocket"],
    hero: "laptop",
    emblems: ["laptop", "code", "chip"],
  },
  INGE: {
    icons: ["gear", "wrench", "hammer", "blocks", "bulb", "ruler", "rocket", "robot", "setSquare"],
    hero: "robot",
    emblems: ["bulb", "gear", "rocket"],
  },
  ARTE: {
    icons: ["palette", "brush", "note", "guitar", "drum", "crayon", "star", "scissors", "rainbow"],
    hero: "palette",
    emblems: ["brush", "note", "palette"],
  },
  PEST: {
    icons: ["crayon", "palette", "scissors", "note", "brush", "rainbow", "star", "flower", "heart"],
    hero: "rainbow",
    emblems: ["crayon", "rainbow", "palette"],
  },
  EDFI: {
    icons: ["ball", "trophy", "medal", "whistle", "stopwatch", "sneaker", "flag", "star"],
    hero: "trophy",
    emblems: ["sneaker", "whistle", "trophy"],
  },
  PCOR: {
    icons: ["ball", "kite", "sneaker", "star", "sun", "medal", "heart", "cloud"],
    hero: "kite",
    emblems: ["ball", "kite", "medal"],
  },
  PSOC: {
    icons: ["heart", "smiley", "friends", "sun", "rainbow", "flower", "hands", "star"],
    hero: "friends",
    emblems: ["smiley", "hands", "friends"],
  },
  ETIC: {
    icons: ["heart", "balance", "dove", "hands", "star", "bulb", "smiley", "flower"],
    hero: "balance",
    emblems: ["heart", "hands", "balance"],
  },
};

/* ------------------------------------------------------------------------- */
/* Utilidades                                                                */
/* ------------------------------------------------------------------------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function distance(a, b) {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

/** Contexto de color: rellenos que no se confunden con el fondo y contorno legible. */
function colorContext(bg, outline) {
  return {
    o: outline,
    f(name) {
      const color = PALETTE[name] ?? name;
      if (distance(color, bg) < 80) {
        const alt = PALETTE[ALT[name]] ?? "#FFFFFF";
        return distance(alt, bg) < 80 ? "#FFFFFF" : alt;
      }
      return color;
    },
  };
}

const GLYPH_COLORS = ["red", "blue", "green", "purple", "orange", "pink", "sky"];

function iconMarkup(name, c, rand) {
  const [kind, ch] = name.split(":");
  if (ch !== undefined && GLYPHS[ch]) {
    const color = c.f(GLYPH_COLORS[Math.floor(rand() * GLYPH_COLORS.length)]);
    return `<path d="${GLYPHS[ch]}" fill="none" stroke="${c.o}" stroke-width="15"/><path d="${GLYPHS[ch]}" fill="none" stroke="${color}" stroke-width="8"/>`;
  }
  const fn = ICONS[kind];
  if (!fn) throw new Error(`Ícono doodle desconocido: ${name}`);
  return fn(c);
}

function placeIcon(markup, x, y, size, rot, outline, strokeWidth = 3.6) {
  const s = (size / 100).toFixed(3);
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${s}) translate(-50 -50)" stroke="${outline}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" fill="none">${markup}</g>`;
}

function roughFilter(id, seed, freq, scale, w, h) {
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="-20" y="-20" width="${w + 40}" height="${h + 40}"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
}

/* ------------------------------------------------------------------------- */
/* Portadas                                                                  */
/* ------------------------------------------------------------------------- */
function buildBanner(subject, variant) {
  const { width: W, height: H } = DOODLE_BANNER_SIZE;
  const art = ART[subject.code];
  const rand = mulberry32(hashSeed(`${subject.code}-${variant.n}`));
  const bg = variant.background;
  // Contorno oscuro siempre: los detalles internos de cada dibujo se leen sobre cualquier fondo.
  const outline = INK;
  const c = colorContext(bg, outline);
  const placed = [];
  const layers = [];

  const fits = (x, y, r, pad = 0.9) => placed.every((p) => Math.hypot(p.x - x, p.y - y) > (p.r + r) * pad);
  const icons = [...art.icons].sort(() => rand() - 0.5);
  let cursor = 0;
  const nextIcon = () => icons[cursor++ % icons.length];
  const jitter = (amp) => (rand() - 0.5) * 2 * amp;

  // Manchas suaves de fondo para dar profundidad sin texto.
  const blobs = [];
  for (let i = 0; i < 4; i++) {
    blobs.push(
      `<circle cx="${(rand() * W).toFixed(0)}" cy="${(rand() * H).toFixed(0)}" r="${(120 + rand() * 140).toFixed(0)}" fill="#FFFFFF" fill-opacity="0.09"/>`,
    );
  }

  const scatter = (count, minSize, maxSize, area) => {
    for (let n = 0, tries = 0; n < count && tries < 4000; tries++) {
      const size = minSize + rand() * (maxSize - minSize);
      const x = area.x0 + rand() * (area.x1 - area.x0);
      const y = area.y0 + rand() * (area.y1 - area.y0);
      if (!fits(x, y, size / 2)) continue;
      placed.push({ x, y, r: size / 2 });
      layers.push(placeIcon(iconMarkup(nextIcon(), c, rand), x, y, size, jitter(16), outline));
      n++;
    }
  };

  if (variant.n === 1) {
    // Dispersión libre, más densa a la derecha (la izquierda queda tras la etiqueta).
    scatter(8, 125, 175, { x0: 860, x1: 1550, y0: 85, y1: 315 });
    scatter(7, 95, 135, { x0: 50, x1: 900, y0: 80, y1: 320 });
  } else if (variant.n === 2) {
    // Protagonista grande con destellos alrededor, como un dibujo central.
    const hx = 1290;
    const hy = 200;
    const hs = 250;
    placed.push({ x: hx, y: hy, r: hs / 2 + 30 });
    const rays = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.2;
      if (rand() < 0.25) continue;
      const r0 = 150 + rand() * 6;
      const r1 = r0 + 22 + rand() * 14;
      rays.push(
        `<path d="M${(hx + r0 * Math.cos(a)).toFixed(1)} ${(hy + r0 * Math.sin(a)).toFixed(1)} L${(hx + r1 * Math.cos(a)).toFixed(1)} ${(hy + r1 * Math.sin(a)).toFixed(1)}" stroke="${outline}" stroke-width="5" stroke-linecap="round"/>`,
      );
    }
    layers.push(rays.join(""));
    layers.push(placeIcon(iconMarkup(art.hero, c, rand), hx, hy, hs, jitter(6), outline, 3.2));
    scatter(4, 105, 140, { x0: 880, x1: 1570, y0: 80, y1: 320 });
    scatter(7, 95, 130, { x0: 50, x1: 960, y0: 80, y1: 320 });
  } else {
    // Guirnalda: un cordel ondulado del que cuelgan los dibujos.
    const wave = (x) => 92 + 34 * Math.sin(x / 190 + 0.6);
    let d = `M-20 ${wave(-20).toFixed(1)}`;
    for (let x = 0; x <= W + 20; x += 20) d += ` L${x} ${wave(x).toFixed(1)}`;
    layers.push(`<path d="${d}" fill="none" stroke="${outline}" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 0"/>`);
    for (let x = 110; x < W; x += 175 + rand() * 30) {
      const size = 112 + rand() * 30;
      const y = wave(x) + 26 + size / 2 + rand() * 20;
      const clip = `<path d="M${x.toFixed(1)} ${wave(x).toFixed(1)} L${x.toFixed(1)} ${(y - size / 2 + 6).toFixed(1)}" stroke="${outline}" stroke-width="3" stroke-linecap="round"/><rect x="${(x - 6).toFixed(1)}" y="${(wave(x) - 6).toFixed(1)}" width="12" height="16" rx="3" fill="${c.f("yellow")}" stroke="${outline}" stroke-width="3"/>`;
      placed.push({ x, y, r: size / 2 });
      layers.push(clip + placeIcon(iconMarkup(nextIcon(), c, rand), x, y, size, jitter(10), outline));
    }
    scatter(5, 70, 90, { x0: 60, x1: 1540, y0: 300, y1: 335 });
  }

  // Rellenos: destellos, puntos, espirales y estrellitas.
  const fillerKeys = Object.keys(FILLERS);
  const accents = [c.f("white"), c.f("yellow"), c.f("pink"), outline];
  for (let n = 0, tries = 0; n < 34 && tries < 3000; tries++) {
    const size = 22 + rand() * 22;
    const x = 20 + rand() * (W - 40);
    const y = 20 + rand() * (H - 40);
    if (!fits(x, y, size / 2, 1)) continue;
    placed.push({ x, y, r: size / 2 });
    const key = fillerKeys[Math.floor(rand() * fillerKeys.length)];
    const color = accents[Math.floor(rand() * accents.length)];
    const s = (size / 40).toFixed(3);
    layers.push(
      `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${jitter(30).toFixed(1)}) scale(${s}) translate(-20 -20)" stroke="${outline}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${FILLERS[key](color)}</g>`,
    );
    n++;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<title>${subject.subjectName} · portada ilustrada ${variant.n}</title>
<defs>${roughFilter("rough", hashSeed(subject.slug) % 97, 0.022, 5, W, H)}</defs>
<rect width="${W}" height="${H}" fill="${bg}"/>
${blobs.join("")}
<g filter="url(#rough)">
${layers.join("\n")}
</g>
</svg>`;
}

/* ------------------------------------------------------------------------- */
/* Emblemas                                                                  */
/* ------------------------------------------------------------------------- */
function scallopPath(cx, cy, R, bumps) {
  let d = "";
  for (let i = 0; i < bumps; i++) {
    const a0 = (i / bumps) * Math.PI * 2;
    const a1 = ((i + 1) / bumps) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const p0 = [cx + R * Math.cos(a0), cy + R * Math.sin(a0)];
    const p1 = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)];
    const ctrl = [cx + (R + 22) * Math.cos(am), cy + (R + 22) * Math.sin(am)];
    d += `${i === 0 ? `M${p0[0].toFixed(1)} ${p0[1].toFixed(1)}` : ""} Q${ctrl[0].toFixed(1)} ${ctrl[1].toFixed(1)} ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}`;
  }
  return `${d} Z`;
}

function buildEmblem(subject, tierIndex) {
  const S = EMBLEM_SIZE;
  const art = ART[subject.code];
  const rand = mulberry32(hashSeed(`${subject.code}-emblem-${tierIndex}`));
  const colors = subject.banners.map((b) => b.background);
  const icon = art.emblems[tierIndex];
  const cx = 128;
  const stroke = `stroke="${INK}" stroke-width="5" stroke-linejoin="round"`;
  const white = colorContext("#FFFFFF", INK);
  const parts = [];

  if (tierIndex === 0) {
    const cy = 128;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="108" fill="${colors[0]}" ${stroke}/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="92" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-dasharray="2 11" stroke-linecap="round"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="74" fill="#FFFFFF" ${stroke}/>`);
    parts.push(placeIcon(iconMarkup(icon, white, rand), cx, cy, 122, (rand() - 0.5) * 12, INK, 4));
  } else if (tierIndex === 1) {
    const cy = 128;
    parts.push(`<path d="${scallopPath(cx, cy, 96, 14)}" fill="${colors[1]}" ${stroke}/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="76" fill="#FFFFFF" ${stroke}/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="66" fill="none" stroke="${colors[1]}" stroke-width="4" stroke-dasharray="10 8" stroke-linecap="round"/>`);
    parts.push(placeIcon(iconMarkup(icon, white, rand), cx, cy, 114, (rand() - 0.5) * 12, INK, 4));
  } else {
    const cy = 112;
    // Cintas que cuelgan detrás de la medalla.
    parts.push(`<path d="M96 150 L62 246 L86 232 L100 252 L124 160 Z" fill="${colors[0]}" ${stroke}/>`);
    parts.push(`<path d="M160 150 L194 246 L170 232 L156 252 L132 160 Z" fill="${colors[1]}" ${stroke}/>`);
    parts.push(`<path d="${starPath(cx, cy, 106, 88, 12, -90)}" fill="#FFC93C" ${stroke}/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="72" fill="${colors[2]}" ${stroke}/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="58" fill="#FFFFFF" ${stroke}/>`);
    parts.push(placeIcon(iconMarkup(icon, white, rand), cx, cy, 98, (rand() - 0.5) * 10, INK, 4.4));
  }

  // Destellos alrededor.
  const sparkles = [
    [34, 40, 26],
    [222, 46, 20],
    [226, 200, 16],
  ];
  for (const [x, y, size] of sparkles.slice(0, tierIndex + 1)) {
    parts.push(
      `<g transform="translate(${x} ${y}) scale(${(size / 40).toFixed(3)}) translate(-20 -20)" stroke="${INK}" stroke-width="3.4" stroke-linejoin="round">${FILLERS.sparkle("#FFD23F")}</g>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
<title>${subject.subjectName} · ${subject.emblemNames[tierIndex]}</title>
<defs>${roughFilter("rough", 7 + tierIndex, 0.04, 3, S, S)}</defs>
<g filter="url(#rough)">${parts.join("\n")}</g>
</svg>`;
}

/* ------------------------------------------------------------------------- */
/* Exportación                                                               */
/* ------------------------------------------------------------------------- */
function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

const report = [];
const only = process.argv[2];

for (const subject of DOODLE_SUBJECTS) {
  if (only && subject.code !== only) continue;
  const svgBanners = join(SVG_OUT, "banners", subject.slug);
  const svgEmblems = join(SVG_OUT, "emblemas", subject.slug);
  const outBanners = join(PUBLIC_OUT, "banners", subject.slug);
  const outEmblems = join(PUBLIC_OUT, "emblemas", subject.slug);
  [svgBanners, svgEmblems, outBanners, outEmblems].forEach(ensureDir);

  for (const variant of subject.banners) {
    const svg = buildBanner(subject, variant);
    writeFileSync(join(svgBanners, `doodle-${variant.n}.svg`), svg);
    const full = join(outBanners, `doodle-${variant.n}.webp`);
    const mini = join(outBanners, `doodle-${variant.n}-mini.webp`);
    await sharp(Buffer.from(svg), { density: 72 }).webp({ quality: 74, effort: 6, smartSubsample: true }).toFile(full);
    await sharp(Buffer.from(svg), { density: 72 })
      .resize(DOODLE_BANNER_THUMB_SIZE.width, DOODLE_BANNER_THUMB_SIZE.height)
      .webp({ quality: 70, effort: 6 })
      .toFile(mini);
    report.push([`${subject.slug}/doodle-${variant.n}`, statSync(full).size, statSync(mini).size]);
  }

  EMBLEM_TIERS.forEach((tier, index) => {
    const svg = buildEmblem(subject, index);
    writeFileSync(join(svgEmblems, `${tier}.svg`), svg);
  });
  for (const [index, tier] of EMBLEM_TIERS.entries()) {
    const svg = buildEmblem(subject, index);
    const out = join(outEmblems, `${tier}.webp`);
    await sharp(Buffer.from(svg)).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(out);
    report.push([`emblemas/${subject.slug}/${tier}`, statSync(out).size, 0]);
  }
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
for (const [name, a, b] of report) console.log(`${name.padEnd(48)} ${kb(a).padStart(9)}${b ? `  mini ${kb(b)}` : ""}`);
const banners = report.filter((r) => r[2] > 0);
const emblems = report.filter((r) => r[2] === 0);
if (banners.length) console.log(`\nPortadas: ${banners.length} · promedio ${kb(banners.reduce((s, r) => s + r[1], 0) / banners.length)}`);
if (emblems.length) console.log(`Emblemas: ${emblems.length} · promedio ${kb(emblems.reduce((s, r) => s + r[1], 0) / emblems.length)}`);

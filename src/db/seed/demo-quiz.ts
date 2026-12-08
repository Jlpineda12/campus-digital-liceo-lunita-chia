import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, asc, eq, inArray } from "drizzle-orm";
import { validateQuestionInput } from "@/modules/aula/quizzes/question-schema";
import { specToStorage } from "@/modules/aula/quizzes/engine";
import { detectAllowedMagicBytes } from "@/modules/aula/magic-bytes";
import { createDatabase } from "../client";
import { activities, courseAssignments, courseUnits, quizQuestions, quizSettings, subjects } from "../schema";
import { loadScriptEnv } from "../scripts/env";

/**
 * Cuestionario de demostración con los 9 tipos de pregunta, fórmulas, íconos,
 * una figura y un audio de listening en inglés. Es idempotente: si ya existe,
 * lo reemplaza (y borra sus archivos privados anteriores).
 *
 *   npx tsx src/db/seed/demo-quiz.ts [--curso=<courseAssignmentId>]
 *
 * No sincroniza con SIGA para no alterar planillas reales.
 */

const DEMO_TITLE = "Reto demo · Todos los tipos de pregunta 🚀";

const TRIANGLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
  <rect width="960" height="600" fill="#f5f7ff"/>
  <g font-family="Helvetica, Arial, sans-serif" fill="#1b2559">
    <polygon points="200,480 680,480 200,120" fill="#dfe5ff" stroke="#303296" stroke-width="8" stroke-linejoin="round"/>
    <rect x="200" y="436" width="44" height="44" fill="none" stroke="#303296" stroke-width="6"/>
    <text x="440" y="545" font-size="44" font-weight="700" text-anchor="middle">a = 8 cm</text>
    <text x="150" y="315" font-size="44" font-weight="700" text-anchor="middle" transform="rotate(-90 150 315)">b = 6 cm</text>
    <text x="490" y="270" font-size="52" font-weight="800" fill="#c81e1e">c = ?</text>
    <text x="930" y="80" font-size="34" font-weight="600" fill="#303296" text-anchor="end">Triángulo rectángulo</text>
  </g>
</svg>`;

const LISTENING_SCRIPT =
  "Hi! My name is Tom. I am twelve years old, and I live in Chía, Colombia. My favorite subject at school is math, because I love numbers and solving problems. After school, I play soccer with my friends.";

function storageRoot(): string {
  const configured = process.env.PRIVATE_STORAGE_DIR?.trim();
  return configured ? path.resolve(configured) : path.resolve(process.cwd(), ".storage", "campus");
}

async function storePrivate(folder: "quiz-images" | "quiz-audio", buffer: Buffer, ext: "webp" | "m4a"): Promise<string> {
  const detected = detectAllowedMagicBytes(buffer);
  if (!detected) throw new Error(`El archivo generado para ${folder} no pasó la validación de magic bytes.`);
  const key = `aula/${folder}/${randomUUID()}.${ext}`;
  const full = path.join(storageRoot(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buffer, { mode: 0o600 });
  return key;
}

async function removePrivate(key: string | null): Promise<void> {
  if (!key || !/^aula\/(quiz-images|quiz-audio)\/[0-9a-f-]{36}\.(webp|png|jpg|m4a|mp3)$/.test(key)) return;
  await unlink(path.join(storageRoot(), key)).catch(() => undefined);
}

/** Figura del ejercicio en WebP (sharp viene con Next). */
async function buildTriangleImage(): Promise<Buffer | null> {
  try {
    const { default: sharp } = await import("sharp");
    return await sharp(Buffer.from(TRIANGLE_SVG)).webp({ quality: 82 }).toBuffer();
  } catch {
    console.warn("⚠ No se pudo generar la figura (sharp no disponible). La pregunta queda sin imagen.");
    return null;
  }
}

/** Audio en inglés con la voz del sistema (solo macOS: `say` + `afconvert`). */
async function buildListeningAudio(): Promise<Buffer | null> {
  if (process.platform !== "darwin") {
    console.warn("⚠ El audio de listening solo se genera en macOS. La pregunta queda sin audio.");
    return null;
  }
  const dir = await mkdtemp(path.join(tmpdir(), "demo-quiz-"));
  try {
    const aiff = path.join(dir, "tom.aiff");
    const m4a = path.join(dir, "tom.m4a");
    execFileSync("say", ["-v", "Samantha", "-r", "165", LISTENING_SCRIPT, "-o", aiff]);
    execFileSync("afconvert", ["-f", "m4af", "-d", "aac", "-b", "64000", aiff, m4a]);
    return await readFile(m4a);
  } catch {
    console.warn("⚠ No se pudo generar el audio (voz Samantha no instalada). La pregunta queda sin audio.");
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

type DemoQuestion = {
  prompt: string;
  points?: number;
  feedback: string;
  competency: string;
  difficulty?: "BASICO" | "MEDIO" | "ALTO";
  spec: unknown;
  media?: "triangle" | "listening";
  imageAlt?: string;
};

const opt = (id: string, label: string) => ({ id, label });

const QUESTIONS: DemoQuestion[] = [
  {
    prompt: "🍕 Una pizza se divide en 8 porciones iguales y te comes 3. ¿Qué fracción de la pizza queda?",
    feedback: "Quedan 8 − 3 = 5 porciones de 8: $\\frac{5}{8}$.",
    competency: "Resuelve problemas con fracciones",
    difficulty: "BASICO",
    spec: {
      type: "SINGLE_CHOICE",
      options: [opt("a", "$\\frac{5}{8}$"), opt("b", "$\\frac{3}{8}$"), opt("c", "$\\frac{1}{2}$"), opt("d", "$\\frac{8}{5}$")],
      correct: ["a"],
    },
  },
  {
    prompt: "Resuelve la ecuación 🧮\n$$2x + 5 = 17$$",
    feedback: "Restamos 5: $2x = 12$. Dividimos entre 2: $x = 6$.",
    competency: "Resuelve ecuaciones lineales",
    spec: {
      type: "SINGLE_CHOICE",
      options: [opt("a", "$x = 6$"), opt("b", "$x = 11$"), opt("c", "$x = 8{,}5$"), opt("d", "$x = -6$")],
      correct: ["a"],
    },
  },
  {
    prompt: "✅ Selecciona TODOS los números primos.",
    feedback: "2, 13 y 29 solo son divisibles entre 1 y sí mismos. El 1 no es primo; 9 = 3·3 y 21 = 3·7.",
    competency: "Reconoce números primos y compuestos",
    spec: {
      type: "MULTI_CHOICE",
      options: [opt("a", "2"), opt("b", "9"), opt("c", "13"), opt("d", "21"), opt("e", "29"), opt("f", "1")],
      correct: ["a", "c", "e"],
    },
  },
  {
    prompt: "¿Verdadero o falso? $(-3)^{2} = -9$",
    feedback: "Falso: $(-3)^{2} = (-3)\\cdot(-3) = 9$. Menos por menos da más.",
    competency: "Aplica propiedades de la potenciación",
    spec: {
      type: "TRUE_FALSE",
      options: [opt("opt-true", "Verdadero"), opt("opt-false", "Falso")],
      correct: ["opt-false"],
    },
  },
  {
    prompt: "📐 Observa la figura. ¿Cuánto mide la hipotenusa $c$ del triángulo rectángulo?\nUsa el teorema de Pitágoras: $c = \\sqrt{a^{2} + b^{2}}$",
    feedback: "$c = \\sqrt{8^{2} + 6^{2}} = \\sqrt{64 + 36} = \\sqrt{100} = 10$ cm.",
    competency: "Aplica el teorema de Pitágoras",
    difficulty: "ALTO",
    media: "triangle",
    imageAlt: "Triángulo rectángulo con catetos a = 8 cm y b = 6 cm; la hipotenusa c es desconocida.",
    spec: { type: "NUMERIC", value: 10, tolerance: 0, unit: "cm" },
  },
  {
    prompt: "🔗 Une cada operación con su resultado.",
    feedback: "$\\sqrt{49} = 7$, $2^{5} = 32$, $\\frac{3}{4}$ de 20 = 15 y el 15 % de 200 = 30.",
    competency: "Calcula potencias, raíces, fracciones y porcentajes",
    spec: {
      type: "MATCHING",
      left: [opt("l1", "$\\sqrt{49}$"), opt("l2", "$2^{5}$"), opt("l3", "$\\frac{3}{4}$ de 20"), opt("l4", "15 % de 200")],
      right: [opt("r1", "7"), opt("r2", "32"), opt("r3", "15"), opt("r4", "30"), opt("r5", "25")],
      pairs: { l1: "r1", l2: "r2", l3: "r3", l4: "r4" },
    },
  },
  {
    prompt: "📊 Ordena los números de MENOR a MAYOR.",
    feedback: "$-\\frac{3}{2} = -1{,}5$ es el menor; luego $-0{,}5$, $0$, $\\frac{2}{3} \\approx 0{,}67$ y $\\sqrt{2} \\approx 1{,}41$.",
    competency: "Compara y ordena números racionales e irracionales",
    spec: {
      type: "ORDERING",
      items: [opt("i1", "$-\\frac{3}{2}$"), opt("i2", "$-0{,}5$"), opt("i3", "$0$"), opt("i4", "$\\frac{2}{3}$"), opt("i5", "$\\sqrt{2}$")],
    },
  },
  {
    prompt: "🟦 Un cuadrado de lado 5 cm tiene un perímetro de [[20]] cm y un área de [[25]] cm².\n(Recuerda: $P = 4l$ y $A = l^{2}$)",
    feedback: "$P = 4 \\cdot 5 = 20$ cm y $A = 5^{2} = 25$ cm².",
    competency: "Calcula perímetro y área",
    difficulty: "BASICO",
    spec: { type: "FILL_BLANK" },
  },
  {
    prompt: "🎧 Listening: escucha el audio. What is Tom's favorite subject? (Write it in English)",
    feedback: "Tom says: “My favorite subject at school is math”.",
    competency: "Comprende información específica en un audio en inglés",
    media: "listening",
    spec: { type: "SHORT_TEXT", accepted: ["math", "maths", "mathematics"] },
  },
  {
    prompt: "🎧 Listening: escucha el mismo audio. How old is Tom?",
    feedback: "Tom says: “I am twelve years old”.",
    competency: "Comprende información específica en un audio en inglés",
    difficulty: "BASICO",
    media: "listening",
    spec: {
      type: "SINGLE_CHOICE",
      options: [opt("a", "Ten"), opt("b", "Eleven"), opt("c", "Twelve"), opt("d", "Thirteen")],
      correct: ["c"],
    },
  },
  {
    prompt: "✏️ Pregunta abierta: explica con tus palabras cómo usarías las fracciones en una receta de cocina 🍰. Da un ejemplo con números.",
    points: 2,
    feedback: "Tu docente revisará esta respuesta.",
    competency: "Comunica razonamientos matemáticos en contextos cotidianos",
    spec: {
      type: "ESSAY",
      minWords: 25,
      guide: "Menciona una fracción concreta (p. ej. ½ taza), explica qué representa y cómo cambiaría si se duplica la receta.",
    },
  },
];

async function main() {
  loadScriptEnv();
  const db = createDatabase();
  try {
    const arg = process.argv.find((a) => a.startsWith("--curso="))?.slice("--curso=".length);

    const [course] = arg
      ? await db
          .select({ id: courseAssignments.id })
          .from(courseAssignments)
          .where(eq(courseAssignments.id, arg))
          .limit(1)
      : await db
          .select({ id: courseAssignments.id })
          .from(courseAssignments)
          .innerJoin(subjects, eq(subjects.id, courseAssignments.subjectId))
          .innerJoin(courseUnits, eq(courseUnits.courseAssignmentId, courseAssignments.id))
          .where(eq(subjects.name, "Matemáticas"))
          .orderBy(asc(courseAssignments.id))
          .limit(1);
    if (!course) throw new Error("No se encontró un curso (pasa --curso=<id>).");

    const [unit] = await db
      .select({ id: courseUnits.id, title: courseUnits.title })
      .from(courseUnits)
      .where(eq(courseUnits.courseAssignmentId, course.id))
      .orderBy(asc(courseUnits.displayOrder))
      .limit(1);
    if (!unit) throw new Error("El curso no tiene unidades. Crea una desde Órbita Virtual.");

    // Reemplaza la versión anterior del demo y sus archivos privados.
    const previous = await db
      .select({ id: activities.id })
      .from(activities)
      .where(and(eq(activities.unitId, unit.id), eq(activities.title, DEMO_TITLE)));
    if (previous.length > 0) {
      const ids = previous.map((p) => p.id);
      const oldMedia = await db
        .select({ image: quizQuestions.imageStorageKey, audio: quizQuestions.audioStorageKey })
        .from(quizQuestions)
        .where(inArray(quizQuestions.activityId, ids));
      await db.delete(activities).where(inArray(activities.id, ids));
      await Promise.all([...new Set(oldMedia.flatMap((m) => [m.image, m.audio]))].map((k) => removePrivate(k)));
    }

    const [imageBuf, audioBuf] = await Promise.all([buildTriangleImage(), buildListeningAudio()]);
    const imageKey = imageBuf ? await storePrivate("quiz-images", imageBuf, "webp") : null;
    const audioKey = audioBuf ? await storePrivate("quiz-audio", audioBuf, "m4a") : null;

    const rows = QUESTIONS.map((q, i) => {
      const result = validateQuestionInput(
        { prompt: q.prompt, points: q.points ?? 1, feedback: q.feedback, competency: q.competency, difficulty: q.difficulty ?? "MEDIO" },
        q.spec,
      );
      if (!result.ok) throw new Error(`Pregunta ${i + 1}: ${result.message}`);
      const v = result.value;
      const stored = specToStorage(v.spec);
      return {
        questionType: v.spec.type,
        promptSanitized: v.prompt,
        imageStorageKey: q.media === "triangle" ? imageKey : null,
        imageAlt: q.media === "triangle" && imageKey ? (q.imageAlt ?? "") : "",
        audioStorageKey: q.media === "listening" ? audioKey : null,
        audioMaxPlays: q.media === "listening" && audioKey ? 3 : 0,
        optionsJson: stored.optionsJson,
        correctAnswerJson: stored.correctAnswerJson,
        points: v.points,
        displayOrder: i,
        feedbackText: v.feedback,
        competency: v.competency,
        difficulty: v.difficulty,
      };
    });

    const activityId = await db.transaction(async (tx) => {
      const [activity] = await tx
        .insert(activities)
        .values({
          unitId: unit.id,
          type: "QUIZ",
          title: DEMO_TITLE,
          instructionsSanitized:
            "Cuestionario de demostración con todos los tipos de pregunta: selección, verdadero/falso, emparejar, ordenar, completar, numérica, listening en inglés y pregunta abierta. Se presenta en pantalla completa como un examen.",
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          timeLimitMinutes: 30,
          maxAttempts: 3,
          maxScore: 5.0,
          allowLate: true,
          syncToSiga: false,
          isPublished: true,
        })
        .returning({ id: activities.id });
      if (!activity) throw new Error("No se pudo crear la actividad.");

      await tx.insert(quizSettings).values({
        activityId: activity.id,
        shuffleQuestions: false,
        shuffleOptions: true,
        reviewMode: "IMMEDIATE",
        examMode: true,
        lockNavigation: false,
        maxFocusLosses: 5,
        // Anti fotos e IA: 90 s por pregunta (6 min la abierta) y sin regresar.
        secondsPerQuestion: 90,
        gradePolicy: "BEST",
      });
      await tx.insert(quizQuestions).values(rows.map((r) => ({ ...r, activityId: activity.id })));
      return activity.id;
    });

    console.log(`✔ Cuestionario demo creado en «${unit.title}» (${rows.length} preguntas).`);
    console.log(`  Ver: /aula/${course.id}/quiz/${activityId}`);
    if (!imageKey || !audioKey) console.log("  (Algunas ayudas multimedia no se generaron en este equipo.)");
  } finally {
    await db.$client.end();
  }
}

main().catch((err: unknown) => {
  console.error("✖ Error creando el cuestionario demo:", err);
  process.exitCode = 1;
});

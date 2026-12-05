import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeItems } from "./analysis";
import {
  buildAttemptLayout,
  computeAttemptDeadline,
  effectiveTimeLimit,
  evaluateAttemptAnswers,
  fillBlankToSource,
  gradeAnswer,
  isBeforeDeadline,
  pickPolicyScore,
  normalizeAnswerText,
  parseFillBlankSource,
  parseLocaleNumber,
  specFromStorage,
  specToStorage,
  splitFillBlankPrompt,
  toPublicShape,
  type QuestionSpec,
} from "./engine";

/** Generador determinista para pruebas de barajado. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const matching: QuestionSpec = {
  type: "MATCHING",
  left: [
    { id: "l1", label: "Corazón" },
    { id: "l2", label: "Pulmón" },
    { id: "l3", label: "Riñón" },
  ],
  right: [
    { id: "r1", label: "Bombea sangre" },
    { id: "r2", label: "Intercambia gases" },
    { id: "r3", label: "Filtra la sangre" },
  ],
  pairs: { l1: "r1", l2: "r2", l3: "r3" },
};

const ordering: QuestionSpec = {
  type: "ORDERING",
  items: [
    { id: "a", label: "Germinación" },
    { id: "b", label: "Crecimiento" },
    { id: "c", label: "Floración" },
    { id: "d", label: "Fructificación" },
  ],
};

describe("Motor de exámenes: tipos de pregunta", () => {
  it("normaliza respuestas escritas sin tildes, mayúsculas ni punto final", () => {
    assert.equal(normalizeAnswerText("  Bogotá D.C. "), "bogota d.c");
    assert.equal(normalizeAnswerText("FOTOSÍNTESIS!"), "fotosintesis");
  });

  it("lee números con coma o punto decimal", () => {
    assert.equal(parseLocaleNumber("3,5"), 3.5);
    assert.equal(parseLocaleNumber("1.250,75"), 1250.75);
    assert.equal(parseLocaleNumber("-2"), -2);
    assert.equal(parseLocaleNumber("dos"), null);
    assert.equal(parseLocaleNumber(""), null);
  });

  it("califica emparejar con crédito por pareja", () => {
    assert.deepEqual(gradeAnswer(matching, ["l1:r1", "l2:r2", "l3:r3"]), { ratio: 1, status: "correct" });
    const partial = gradeAnswer(matching, ["l1:r1", "l2:r3", "l3:r2"]);
    assert.equal(partial.status, "partial");
    assert.ok(Math.abs(partial.ratio - 1 / 3) < 1e-9);
    assert.equal(gradeAnswer(matching, []).status, "unanswered");
  });

  it("califica ordenar con crédito parcial por secuencia", () => {
    assert.equal(gradeAnswer(ordering, ["a", "b", "c", "d"]).ratio, 1);
    // Un elemento fuera de lugar conserva 3 de 4 en secuencia → (3-1)/(4-1)
    assert.ok(Math.abs(gradeAnswer(ordering, ["b", "a", "c", "d"]).ratio - 2 / 3) < 1e-9);
    assert.equal(gradeAnswer(ordering, ["d", "c", "b", "a"]).ratio, 0);
    // Respuestas que no son una permutación válida no puntúan
    assert.equal(gradeAnswer(ordering, ["a", "a", "b", "c"]).ratio, 0);
  });

  it("completar espacios: interpreta [[respuesta|variante]] y califica por espacio", () => {
    const { prompt, accepted } = parseFillBlankSource("La capital es [[Bogotá|Bogota D.C.]] y el río es el [[Magdalena]].");
    assert.equal(prompt, "La capital es {{1}} y el río es el {{2}}.");
    assert.deepEqual(accepted, [["Bogotá", "Bogota D.C."], ["Magdalena"]]);
    assert.equal(fillBlankToSource(prompt, accepted), "La capital es [[Bogotá|Bogota D.C.]] y el río es el [[Magdalena]].");
    assert.deepEqual(splitFillBlankPrompt(prompt).map((p) => p.kind), ["text", "blank", "text", "blank", "text"]);

    const spec: QuestionSpec = { type: "FILL_BLANK", accepted };
    assert.equal(gradeAnswer(spec, ["bogota", "MAGDALENA"]).ratio, 1);
    assert.equal(gradeAnswer(spec, ["Medellín", "Magdalena"]).ratio, 0.5);
  });

  it("numérica con margen de error y respuesta corta con variantes", () => {
    const num: QuestionSpec = { type: "NUMERIC", value: 9.8, tolerance: 0.1, unit: "m/s²" };
    assert.equal(gradeAnswer(num, ["9,75"]).status, "correct");
    assert.equal(gradeAnswer(num, ["10"]).status, "wrong");
    const short: QuestionSpec = { type: "SHORT_TEXT", accepted: ["Fotosíntesis"] };
    assert.equal(gradeAnswer(short, ["fotosintesis"]).status, "correct");
    assert.equal(gradeAnswer(short, ["respiración"]).status, "wrong");
  });

  it("la pregunta abierta queda pendiente hasta que el docente la califica", () => {
    const essay: QuestionSpec = { type: "ESSAY", minWords: 30, guide: "Menciona causas y consecuencias." };
    const qs = [
      { id: "q1", points: 2, spec: { type: "SINGLE_CHOICE", options: [], correct: ["a"] } as QuestionSpec },
      { id: "q2", points: 3, spec: essay },
    ];
    const before = evaluateAttemptAnswers(qs, { q1: ["a"], q2: ["Mi análisis…"] });
    assert.equal(before.pendingManual, 1);
    assert.equal(before.earnedPoints, 2);
    const after = evaluateAttemptAnswers(qs, { q1: ["a"], q2: ["Mi análisis…"] }, { q2: { points: 3 } });
    assert.equal(after.pendingManual, 0);
    assert.equal(after.earnedPoints, 5);
    assert.equal(after.sieeScore, 5.0);
    // El docente no puede dar más puntos que el máximo
    assert.equal(evaluateAttemptAnswers(qs, { q2: ["x"] }, { q2: { points: 99 } }).earnedPoints, 3);
  });

  it("guarda y recupera cada tipo sin perder la clave", () => {
    for (const spec of [matching, ordering]) {
      const stored = specToStorage(spec);
      assert.deepEqual(specFromStorage(spec.type, stored.optionsJson, stored.correctAnswerJson), spec);
    }
  });
});

describe("Motor de exámenes: versiones por estudiante y seguridad", () => {
  it("nunca envía ordenar en el orden correcto ni emparejar alineado", () => {
    const pub = toPublicShape(ordering);
    assert.notDeepEqual(
      pub.options.map((o) => o.id),
      ["a", "b", "c", "d"],
    );
    const layout = buildAttemptLayout(
      [
        { id: "o", spec: ordering },
        { id: "m", spec: matching },
      ],
      { shuffleQuestions: false, shuffleOptions: false, drawCount: null },
      seeded(7),
    );
    assert.notDeepEqual(layout.optionOrder.o, ["a", "b", "c", "d"]);
    assert.equal(layout.optionOrder.m?.length, 3);
  });

  it("sortea N preguntas distintas y conserva el orden del docente si no se baraja", () => {
    const qs = Array.from({ length: 10 }, (_, i) => ({
      id: `q${i}`,
      spec: { type: "TRUE_FALSE", options: [], correct: ["t"] } as QuestionSpec,
    }));
    const layout = buildAttemptLayout(qs, { shuffleQuestions: false, shuffleOptions: true, drawCount: 4 }, seeded(42));
    assert.equal(layout.questionOrder.length, 4);
    assert.equal(new Set(layout.questionOrder).size, 4);
    const idx = layout.questionOrder.map((id) => Number(id.slice(1)));
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
  });

  it("aplica tiempo adicional PIAR y respeta el cierre del cuestionario", () => {
    assert.equal(effectiveTimeLimit(40, 25), 50);
    assert.equal(effectiveTimeLimit(null, 50), null);
    const start = new Date("2026-12-04T15:00:00Z");
    assert.equal(
      computeAttemptDeadline({ startedAt: start, timeLimitMinutes: 30, extraTimePercent: 50, closesAt: null })?.toISOString(),
      "2026-12-04T15:45:00.000Z",
    );
    const close = new Date("2026-12-04T15:20:00Z");
    assert.equal(
      computeAttemptDeadline({ startedAt: start, timeLimitMinutes: 30, extraTimePercent: 0, closesAt: close })?.toISOString(),
      close.toISOString(),
    );
    assert.equal(isBeforeDeadline(close, new Date("2026-12-04T15:20:20Z")), true);
    assert.equal(isBeforeDeadline(close, new Date("2026-12-04T15:21:00Z")), false);
  });
});

describe("Análisis de ítems", () => {
  const q: QuestionSpec = {
    type: "SINGLE_CHOICE",
    options: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
      { id: "c", label: "C" },
    ],
    correct: ["a"],
  };

  it("calcula dificultad, discriminación y el distractor más elegido", () => {
    // Los mejores aciertan, los peores eligen «b»
    const attempts = Array.from({ length: 10 }, (_, i) => ({
      totalRatio: i / 10,
      byQuestion: { q: { ratio: i >= 5 ? 1 : 0, answer: [i >= 5 ? "a" : "b"] } },
    }));
    const [item] = analyzeItems([{ id: "q", spec: q }], attempts);
    assert.equal(item?.n, 10);
    assert.equal(item?.difficulty, 0.5);
    assert.equal(item?.discrimination, 1);
    assert.equal(item?.topDistractorId, "b");
    assert.equal(item?.verdict, "adecuada");
  });

  it("marca para revisar una pregunta que aciertan más los de menor rendimiento", () => {
    const attempts = Array.from({ length: 10 }, (_, i) => ({
      totalRatio: i / 10,
      byQuestion: { q: { ratio: i < 5 ? 1 : 0, answer: [i < 5 ? "a" : "c"] } },
    }));
    assert.equal(analyzeItems([{ id: "q", spec: q }], attempts)[0]?.verdict, "revisar");
    assert.equal(analyzeItems([{ id: "q", spec: q }], [])[0]?.verdict, "sin_datos");
  });
});

describe("Nota que sube a SIGA según la configuración del examen", () => {
  const attempts = [
    { attemptNumber: 1, finalScore: 4.5 },
    { attemptNumber: 2, finalScore: 3.2 },
    { attemptNumber: 3, finalScore: null }, // pendiente de revisión: no cuenta
  ];
  it("aplica mejor intento, último intento o promedio", () => {
    assert.equal(pickPolicyScore(attempts, "BEST"), 4.5);
    assert.equal(pickPolicyScore(attempts, "LAST"), 3.2);
    assert.equal(pickPolicyScore(attempts, "AVERAGE"), 3.9);
    assert.equal(pickPolicyScore([{ attemptNumber: 1, finalScore: null }], "BEST"), null);
  });
});

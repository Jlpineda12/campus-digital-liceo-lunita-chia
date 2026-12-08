"use client";

import { CheckCircle2, CircleDashed, MessageSquareText, XCircle } from "lucide-react";
import type { AnswerStatus, ManualGrade, QuestionResult } from "@/modules/aula/quizzes/engine";
import type { ReviewQuestion } from "@/modules/aula/quizzes/queries";
import { OPTION_LETTERS, QuestionPrompt } from "./QuestionInput";
import { MathText } from "./MathText";

const STATUS_META: Record<AnswerStatus, { label: string; cls: string }> = {
  correct: { label: "Correcta", cls: "bg-green-l text-green-solid" },
  graded: { label: "Calificada", cls: "bg-sky-l text-sky-solid" },
  partial: { label: "Parcial", cls: "bg-orange-l text-orange-solid" },
  wrong: { label: "Incorrecta", cls: "bg-red-l text-red-solid" },
  unanswered: { label: "Sin responder", cls: "bg-cloud text-muted" },
  pending: { label: "Por calificar", cls: "bg-purple-l text-purple-solid" },
};

function Row({ ok, children, note }: { ok: boolean | null; children: React.ReactNode; note?: string }) {
  const cls =
    ok === true
      ? "border-green-solid/45 bg-green-l/50 text-navy"
      : ok === false
        ? "border-red-solid/40 bg-red-l/45 text-navy"
        : "border-line bg-white text-ink-2";
  return (
    <li className={`flex flex-wrap items-center justify-between gap-2 rounded-control border px-3 py-2 text-sm ${cls}`}>
      <span className="min-w-0 flex-1">{children}</span>
      {note && <span className="shrink-0 text-xs font-bold">{note}</span>}
    </li>
  );
}

/** Revisión de una pregunta: lo que respondió el estudiante y, si se permite, la clave. */
export function QuestionReview({
  index,
  question,
  answer,
  result,
  manual,
}: {
  index: number;
  question: ReviewQuestion;
  answer: readonly string[];
  result: QuestionResult | null;
  manual: ManualGrade | null;
}) {
  const spec = question.spec;
  const status = result?.status ?? "unanswered";
  const meta = STATUS_META[status];

  let body: React.ReactNode = null;
  switch (question.type) {
    case "SINGLE_CHOICE":
    case "MULTI_CHOICE":
    case "TRUE_FALSE": {
      const correct = new Set(spec && "correct" in spec ? spec.correct : []);
      body = (
        <ul className="grid gap-1.5">
          {question.shape.options.map((o, i) => {
            const chosen = answer.includes(o.id);
            const isRight = correct.has(o.id);
            const ok = spec ? (isRight ? true : chosen ? false : null) : chosen ? null : null;
            return (
              <Row
                key={o.id}
                ok={ok}
                note={chosen && isRight ? "Tu respuesta · correcta" : isRight ? "Respuesta correcta" : chosen ? "Tu respuesta" : undefined}
              >
                <strong className="mr-1.5 text-muted">{OPTION_LETTERS[i]}.</strong>
                <MathText text={o.label} />
              </Row>
            );
          })}
        </ul>
      );
      break;
    }
    case "MATCHING": {
      const given = new Map(answer.map((p) => p.split(":") as [string, string]));
      const label = (id: string | undefined) => question.shape.right.find((r) => r.id === id)?.label ?? "Sin responder";
      body = (
        <ul className="grid gap-1.5">
          {question.shape.options.map((l) => {
            const mine = given.get(l.id);
            const right = spec?.type === "MATCHING" ? spec.pairs[l.id] : undefined;
            const ok = spec ? mine === right : null;
            return (
              <Row key={l.id} ok={ok} note={spec && !ok ? `Correcta: ${label(right)}` : undefined}>
                <strong><MathText text={l.label} /></strong> → <MathText text={label(mine)} />
              </Row>
            );
          })}
        </ul>
      );
      break;
    }
    case "ORDERING": {
      const byId = new Map(question.shape.options.map((o) => [o.id, o.label]));
      const canonical = spec?.type === "ORDERING" ? spec.items.map((i) => i.id) : null;
      body = (
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-bold text-muted uppercase">Tu orden</p>
            <ol className="grid gap-1.5">
              {answer.length === 0 ? (
                <Row ok={null}>Sin responder</Row>
              ) : (
                answer.map((id, i) => (
                  <Row key={id} ok={canonical ? canonical[i] === id : null}>
                    {i + 1}. <MathText text={byId.get(id) ?? ""} />
                  </Row>
                ))
              )}
            </ol>
          </div>
          {canonical && (
            <div>
              <p className="mb-1 text-xs font-bold text-muted uppercase">Orden correcto</p>
              <ol className="grid gap-1.5">
                {canonical.map((id, i) => (
                  <Row key={id} ok={null}>
                    {i + 1}. <MathText text={byId.get(id) ?? ""} />
                  </Row>
                ))}
              </ol>
            </div>
          )}
        </div>
      );
      break;
    }
    case "FILL_BLANK":
      body = (
        <ul className="grid gap-1.5">
          {Array.from({ length: question.shape.blanks }, (_, i) => {
            const accepted = spec?.type === "FILL_BLANK" ? spec.accepted[i] ?? [] : [];
            return (
              <Row key={i} ok={null} note={spec ? `Aceptada: ${accepted.join(" / ")}` : undefined}>
                Espacio {i + 1}: <strong>{answer[i]?.trim() || "Sin responder"}</strong>
              </Row>
            );
          })}
        </ul>
      );
      break;
    case "NUMERIC":
    case "SHORT_TEXT": {
      const key =
        spec?.type === "NUMERIC"
          ? `${spec.value}${spec.unit ? ` ${spec.unit}` : ""}${spec.tolerance ? ` (±${spec.tolerance})` : ""}`
          : spec?.type === "SHORT_TEXT"
            ? spec.accepted.join(" / ")
            : null;
      body = (
        <ul className="grid gap-1.5">
          <Row ok={spec ? status === "correct" : null}>
            Tu respuesta: <strong>{answer[0]?.trim() || "Sin responder"}</strong>
          </Row>
          {key && <Row ok={null}>Respuesta esperada: <strong>{key}</strong></Row>}
        </ul>
      );
      break;
    }
    case "ESSAY":
      body = (
        <div className="grid gap-2">
          <p className="rounded-control border border-line bg-white px-3 py-2 text-sm leading-relaxed whitespace-pre-line text-ink-2">
            {answer[0]?.trim() || "Sin responder"}
          </p>
          {manual?.comment && (
            <p className="flex items-start gap-2 rounded-control bg-sky-l/40 px-3 py-2 text-sm text-navy">
              <MessageSquareText className="mt-0.5 size-4 shrink-0 text-sky-solid" aria-hidden />
              <span>
                <strong>Comentario del docente:</strong> {manual.comment}
              </span>
            </p>
          )}
        </div>
      );
      break;
  }

  return (
    <li className="card grid gap-3 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-navy text-xs font-black text-white">
            {index + 1}
          </span>
          <QuestionPrompt question={question} value={answer} className="text-sm font-bold text-navy" />
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-pill px-2.5 py-0.5 text-xs font-bold tabular-nums ${meta.cls}`}>
          {status === "correct" ? (
            <CheckCircle2 className="size-3.5" aria-hidden />
          ) : status === "pending" ? (
            <CircleDashed className="size-3.5" aria-hidden />
          ) : status === "wrong" ? (
            <XCircle className="size-3.5" aria-hidden />
          ) : null}
          {meta.label}
          {result ? ` · ${result.earnedPoints}/${result.maxPoints}` : ""}
        </span>
      </div>
      <div className="sm:pl-8">{body}</div>
      {question.feedback && (
        <p className="rounded-control border-l-4 border-cobalt bg-cloud/60 px-3 py-2 text-sm text-navy sm:ml-8">
          <strong>Para aprender más:</strong> {question.feedback}
        </p>
      )}
    </li>
  );
}

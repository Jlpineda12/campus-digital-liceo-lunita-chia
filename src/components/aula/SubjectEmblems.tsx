import { Lock } from "lucide-react";
import { cx } from "@/components/ui/cx";
import { EMBLEM_SIZE } from "@/modules/aula/doodle-art";
import type { EvaluatedEmblem, SubjectEmblemSet } from "@/modules/aula/subject-emblems";

/** Un emblema ilustrado: a color si se ganó; en gris con candado y barra si está pendiente. */
function EmblemItem({ emblem, compact }: { emblem: EvaluatedEmblem; compact?: boolean }) {
  return (
    <li className="grid content-start justify-items-center gap-1 text-center" data-earned={emblem.earned || undefined}>
      <span className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={emblem.src}
          alt=""
          width={EMBLEM_SIZE}
          height={EMBLEM_SIZE}
          loading="lazy"
          decoding="async"
          className={cx(
            compact ? "size-16" : "size-20",
            "transition-[filter,opacity,transform] duration-300",
            emblem.earned ? "drop-shadow-sm" : "opacity-60 grayscale",
          )}
        />
        {!emblem.earned && (
          <span className="absolute right-0.5 bottom-0.5 grid size-6 place-items-center rounded-full border-2 border-white bg-muted text-white">
            <Lock className="size-3" strokeWidth={2.5} aria-hidden />
          </span>
        )}
      </span>
      <span className="text-xs leading-tight font-extrabold text-navy">{emblem.name}</span>
      <span className="sr-only">{emblem.description}</span>
      {emblem.earned ? (
        <span className="text-[0.7rem] font-extrabold text-green-solid">¡Conseguido!</span>
      ) : (
        <span className="grid w-full max-w-28 gap-0.5">
          <span
            className="block h-1.5 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-label={`Avance del emblema ${emblem.name}`}
            aria-valuemin={0}
            aria-valuemax={emblem.target}
            aria-valuenow={emblem.current}
          >
            <span className="block h-full rounded-full bg-cobalt" style={{ width: `${emblem.percent}%` }} />
          </span>
          <span className="text-[0.68rem] font-semibold text-muted tabular">{emblem.detail}</span>
        </span>
      )}
    </li>
  );
}

/** Tarjeta con los 3 emblemas de una materia. */
export function SubjectEmblemCard({
  set,
  compact = false,
  title,
}: {
  set: SubjectEmblemSet;
  compact?: boolean;
  /** Título opcional (por defecto, el nombre de la materia). */
  title?: string;
}) {
  return (
    <section
      aria-label={`Emblemas de ${set.subjectName}`}
      className="rounded-card border border-line bg-white p-4 shadow-2xs"
    >
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-extrabold text-navy">{title ?? set.subjectName}</h3>
        <span className="text-xs font-bold text-muted tabular">
          {set.earnedCount}/{set.emblems.length}
        </span>
      </div>
      <ul className="grid grid-cols-3 gap-2">
        {set.emblems.map((emblem) => (
          <EmblemItem key={emblem.tier} emblem={emblem} compact={compact} />
        ))}
      </ul>
    </section>
  );
}

/** Estantería de emblemas por materia para la página de insignias. */
export function SubjectEmblemShelf({ sets }: { sets: SubjectEmblemSet[] }) {
  if (sets.length === 0) return null;
  const earned = sets.reduce((sum, s) => sum + s.earnedCount, 0);
  const total = sets.reduce((sum, s) => sum + s.emblems.length, 0);
  return (
    <section aria-labelledby="emblemas-materia" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="emblemas-materia" className="text-step-1 text-navy">
            Emblemas por materia
          </h2>
          <p className="text-sm text-muted">
            Tres por materia: abre 3 recursos, entrega 5 tareas o cuestionarios y logra 3 desempeños Superior.
          </p>
        </div>
        <p className="text-sm font-bold text-muted tabular">
          <span className="text-navy">{earned}</span> de {total} conseguidos
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {sets.map((set) => (
          <SubjectEmblemCard key={set.courseAssignmentId} set={set} />
        ))}
      </div>
    </section>
  );
}

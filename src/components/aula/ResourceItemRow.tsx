"use client";

import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Images,
  PlayCircle,
  Presentation,
  X,
} from "lucide-react";
import { startTransition, useActionState, useRef, useState } from "react";
import type { ResourceType } from "@/db/schema/aula";
import { markResourceViewedAction, type AulaActionState } from "@/modules/aula/actions";

const INITIAL: AulaActionState = { status: "idle" };

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type ResourceRowData = {
  id: string;
  type: ResourceType;
  title: string;
  contentTextOrUrl: string;
  hasFile: boolean;
  fileExt: string | null;
  fileSizeBytes: number | null;
  viewed: boolean;
};

const fileHref = (id: string, download = false) =>
  `/api/aula/archivos?tipo=recurso&id=${id}${download ? "&descargar=1" : ""}`;

function officeBadge(ext: string | null) {
  if (ext === "xlsx") return { label: "XLSX", Icon: FileSpreadsheet, tone: "bg-green-l text-green-solid" };
  if (ext === "pptx") return { label: "PPTX", Icon: Presentation, tone: "bg-orange-l text-orange-solid" };
  return { label: "DOCX", Icon: FileText, tone: "bg-cloud text-cobalt" };
}

/** Fila limpia para un recurso de estudio (PDF o documento seguro, lectura desplegable, video o enlace). */
export function ResourceItemRow({
  courseAssignmentId,
  resource,
  canMarkViewed,
}: {
  courseAssignmentId: string;
  resource: ResourceRowData;
  canMarkViewed: boolean;
}) {
  const [state, action, pending] = useActionState(markResourceViewedAction, INITIAL);
  const isViewed = resource.viewed || state.status === "success";
  const isExternal = resource.type === "LINK" || resource.type === "VIDEO";

  if ((resource.type === "PDF" || resource.type === "FILE") && resource.hasFile) {
    const isPdf = resource.type === "PDF";
    // Los documentos Office no se pueden previsualizar en el navegador: se descargan.
    const viewHref = fileHref(resource.id, !isPdf);
    const downloadHref = fileHref(resource.id, true);
    const sizeLabel = formatBytes(resource.fileSizeBytes);
    const badge = isPdf ? { label: "PDF", Icon: FileText, tone: "bg-red-l text-red-solid" } : officeBadge(resource.fileExt);

    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-bg-2/40 px-4 py-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span
            className={`mt-0.5 inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[0.65rem] font-extrabold ${badge.tone}`}
          >
            {badge.label}
          </span>
          <div className="min-w-0">
            <a
              href={viewHref}
              target={isPdf ? "_blank" : undefined}
              rel={isPdf ? "noopener noreferrer" : undefined}
              className="line-clamp-2 text-sm font-bold text-navy no-underline hover:text-sky-solid"
            >
              {resource.title}
            </a>
            {(resource.contentTextOrUrl || sizeLabel) && (
              <p className="mt-0.5 text-xs text-muted">
                {sizeLabel}
                {sizeLabel && resource.contentTextOrUrl ? " · " : ""}
                {resource.contentTextOrUrl}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isPdf && (
            <a
              href={viewHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-control border border-line-2 bg-white px-2.5 py-1 text-xs font-bold text-navy no-underline hover:bg-cloud"
            >
              <badge.Icon className="size-3.5 text-cobalt" aria-hidden /> Abrir
            </a>
          )}
          <a
            href={downloadHref}
            className="inline-flex items-center gap-1 rounded-control border border-line-2 bg-white px-2.5 py-1 text-xs font-semibold text-navy no-underline hover:bg-cloud"
          >
            <Download className="size-3.5" aria-hidden /> Descargar
          </a>
          {canMarkViewed &&
            (isViewed ? (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-green-solid">
                <CheckCircle2 className="size-3.5" aria-hidden /> Visto
              </span>
            ) : (
              <form action={action}>
                <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
                <input type="hidden" name="resourceId" value={resource.id} />
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-control border border-line-2 bg-white px-2.5 py-1 text-xs font-semibold text-navy hover:bg-cloud"
                >
                  {pending ? "…" : "Marcar visto"}
                </button>
              </form>
            ))}
        </div>
      </div>
    );
  }

  if (resource.type === "IMAGE") {
    return <ResourceImageGallery courseAssignmentId={courseAssignmentId} images={[resource]} canMarkViewed={canMarkViewed} />;
  }

  const Icon =
    resource.type === "VIDEO" ? PlayCircle : resource.type === "LINK" ? ExternalLink : BookOpen;

  if (!isExternal) {
    return (
      <details className="rounded-control border border-line bg-bg-2/40">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-cloud/60">
          <span className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-navy">
            <Icon className="size-4 shrink-0 text-cobalt" aria-hidden />
            <span className="line-clamp-2">{resource.title}</span>
          </span>
          {isViewed && (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-green-solid">
              <CheckCircle2 className="size-3.5" aria-hidden /> Visto
            </span>
          )}
        </summary>
        <div className="grid gap-3 border-t border-line bg-white px-4 py-3.5 text-sm leading-relaxed text-ink-2">
          <p className="whitespace-pre-line">{resource.contentTextOrUrl}</p>
          {canMarkViewed && !isViewed && (
            <form action={action}>
              <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
              <input type="hidden" name="resourceId" value={resource.id} />
              <button
                type="submit"
                disabled={pending}
                className="inline-flex items-center gap-1.5 rounded-control border border-line-2 bg-cloud px-3 py-1.5 text-xs font-bold text-navy hover:border-green-solid hover:bg-green-l/50"
              >
                <CheckCircle2 className="size-3.5 text-green-solid" aria-hidden />
                {pending ? "Guardando…" : "Marcar como leído"}
              </button>
            </form>
          )}
        </div>
      </details>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-bg-2/40 px-4 py-3">
      <a
        href={resource.contentTextOrUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-navy no-underline hover:text-sky-solid"
      >
        <Icon className="size-4 shrink-0 text-sky-solid" aria-hidden />
        <span className="line-clamp-2">{resource.title}</span>
        <ExternalLink className="size-3.5 shrink-0 text-muted" aria-hidden />
      </a>

      {canMarkViewed &&
        (isViewed ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-green-solid">
            <CheckCircle2 className="size-3.5" aria-hidden /> Visto
          </span>
        ) : (
          <form action={action}>
            <input type="hidden" name="courseAssignmentId" value={courseAssignmentId} />
            <input type="hidden" name="resourceId" value={resource.id} />
            <button
              type="submit"
              disabled={pending}
              className="rounded-control border border-line-2 bg-white px-2.5 py-1 text-xs font-semibold text-navy hover:bg-cloud"
            >
              {pending ? "…" : "Marcar visto"}
            </button>
          </form>
        ))}
    </div>
  );
}

/**
 * Galería de imágenes del curso: miniaturas perezosas y visor a pantalla completa
 * (`<dialog>` nativo: atrapa el foco, cierra con Esc y navega con ← →).
 * Abrir una imagen la marca como vista para el estudiante.
 */
export function ResourceImageGallery({
  courseAssignmentId,
  images,
  canMarkViewed,
}: {
  courseAssignmentId: string;
  images: ResourceRowData[];
  canMarkViewed: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const current = images[index];
  const viewedCount = images.filter((img) => img.viewed || seen.has(img.id)).length;

  function markSeen(img: ResourceRowData) {
    if (!canMarkViewed || img.viewed || seen.has(img.id)) return;
    setSeen((prev) => new Set(prev).add(img.id));
    const fd = new FormData();
    fd.set("courseAssignmentId", courseAssignmentId);
    fd.set("resourceId", img.id);
    startTransition(() => {
      void markResourceViewedAction({ status: "idle" }, fd);
    });
  }

  function show(i: number) {
    const next = (i + images.length) % images.length;
    const img = images[next];
    if (!img) return;
    setIndex(next);
    markSeen(img);
  }

  function open(i: number) {
    show(i);
    dialogRef.current?.showModal();
  }

  const caption = images.find((img) => img.contentTextOrUrl)?.contentTextOrUrl ?? "";

  return (
    <div className="grid gap-2.5 rounded-control border border-line bg-bg-2/40 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-navy">
          <Images className="size-4 shrink-0 text-cobalt" aria-hidden />
          <span className="truncate">{images.length > 1 ? `Galería · ${images.length} imágenes` : (current?.title ?? "Imagen")}</span>
        </p>
        {canMarkViewed && viewedCount > 0 && (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-green-solid">
            <CheckCircle2 className="size-3.5" aria-hidden />
            {viewedCount === images.length ? "Visto" : `${viewedCount} de ${images.length} vistas`}
          </span>
        )}
      </div>
      {caption && <p className="text-xs text-muted">{caption}</p>}
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" role="list">
        {images.map((img, i) => (
          <li key={img.id}>
            <button
              type="button"
              onClick={() => open(i)}
              aria-label={`Ampliar imagen: ${img.title}`}
              className="group relative block aspect-[4/3] w-full overflow-hidden rounded-control border border-line bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- archivo privado servido por la API con sesión */}
              <img
                src={fileHref(img.id)}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none"
              />
              {(img.viewed || seen.has(img.id)) && canMarkViewed && (
                <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-white/95 text-green-solid shadow-sm">
                  <CheckCircle2 className="size-3.5" aria-hidden />
                  <span className="sr-only">Vista</span>
                </span>
              )}
            </button>
            {images.length > 1 && <p className="mt-1 truncate text-xs font-semibold text-ink-2">{img.title}</p>}
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        aria-label={current ? `Imagen ${index + 1} de ${images.length}: ${current.title}` : "Imagen"}
        onKeyDown={(e) => {
          if (images.length < 2) return;
          if (e.key === "ArrowRight") show(index + 1);
          if (e.key === "ArrowLeft") show(index - 1);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialogRef.current?.close();
        }}
        className="m-auto max-h-[94dvh] w-[min(96vw,1100px)] overflow-hidden rounded-2xl border-0 bg-navy p-0 text-white backdrop:bg-black/80"
      >
        {current && (
          <figure className="grid max-h-[94dvh] grid-rows-[auto_minmax(0,1fr)] gap-0">
            <figcaption className="flex items-center justify-between gap-3 px-4 py-3 text-sm font-bold">
              <span className="truncate">
                {current.title}
                {images.length > 1 && <span className="ml-2 font-semibold text-white/70">{index + 1} / {images.length}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <a
                  href={fileHref(current.id, true)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-control px-2.5 text-xs font-bold text-white no-underline hover:bg-white/10"
                >
                  <Download className="size-4" aria-hidden /> Descargar
                </a>
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  className="grid size-9 place-items-center rounded-control hover:bg-white/10"
                  aria-label="Cerrar visor"
                  autoFocus
                >
                  <X className="size-5" aria-hidden />
                </button>
              </span>
            </figcaption>
            <div className="relative grid min-h-0 place-items-center bg-black/40 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- archivo privado servido por la API con sesión */}
              <img
                key={current.id}
                src={fileHref(current.id)}
                alt={current.contentTextOrUrl || current.title}
                className="max-h-[80dvh] max-w-full object-contain"
              />
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => show(index - 1)}
                    aria-label="Imagen anterior"
                    className="absolute top-1/2 left-2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-navy/80 text-white hover:bg-navy"
                  >
                    <ChevronLeft className="size-6" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => show(index + 1)}
                    aria-label="Imagen siguiente"
                    className="absolute top-1/2 right-2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-navy/80 text-white hover:bg-navy"
                  >
                    <ChevronRight className="size-6" aria-hidden />
                  </button>
                </>
              )}
            </div>
          </figure>
        )}
      </dialog>
    </div>
  );
}

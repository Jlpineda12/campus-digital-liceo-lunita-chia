/** Agrupación de recursos para la vista del curso (sin dependencias de servidor ni cliente). */

type GroupableResource = { type: string; hasFile: boolean };

export type ResourceGroup<T extends GroupableResource> =
  | { kind: "single"; resource: T }
  | { kind: "gallery"; images: T[] };

/** Une imágenes consecutivas en una sola galería, conservando el orden del docente. */
export function groupResources<T extends GroupableResource>(resources: readonly T[]): ResourceGroup<T>[] {
  const groups: ResourceGroup<T>[] = [];
  for (const r of resources) {
    const last = groups.at(-1);
    if (r.type === "IMAGE" && r.hasFile) {
      if (last?.kind === "gallery") last.images.push(r);
      else groups.push({ kind: "gallery", images: [r] });
    } else {
      groups.push({ kind: "single", resource: r });
    }
  }
  return groups;
}

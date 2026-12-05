import type { NOTIFICATION_CATEGORIES } from "@/db/schema/notifications";

/** Archivo puro: metadatos de las categorías de aviso por correo. */
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface NotificationCategoryMeta {
  label: string;
  description: string;
  /** Si es `false`, el acudiente no puede desactivarla (aviso institucional obligatorio). */
  optional: boolean;
}

export const NOTIFICATION_CATEGORY_META: Record<NotificationCategory, NotificationCategoryMeta> = {
  CIRCULAR: {
    label: "Circulares y comunicados",
    description: "Cuando el colegio o un docente publica una circular para el grupo, grado o nivel de su hijo(a).",
    optional: true,
  },
  OBSERVER: {
    label: "Observador del estudiante",
    description:
      "Cuando se registra una anotación (felicitación, seguimiento académico o de convivencia). Las situaciones tipo II y III se notifican siempre.",
    optional: true,
  },
  TASK: {
    label: "Tareas nuevas",
    description: "Cuando un docente publica una tarea en el Aula Virtual para el curso de su hijo(a).",
    optional: true,
  },
  TASK_REMINDER: {
    label: "Tareas próximas a vencer",
    description: "Recordatorio el día anterior a la fecha límite, solo si la tarea aún no se ha entregado.",
    optional: true,
  },
  ANNOUNCEMENT: {
    label: "Avisos importantes",
    description: "Avisos urgentes de Rectoría, Secretaría o Coordinación. Siempre se envían.",
    optional: false,
  },
};

/** Orden de presentación en la pantalla de preferencias. */
export const NOTIFICATION_CATEGORY_ORDER: readonly NotificationCategory[] = [
  "ANNOUNCEMENT",
  "CIRCULAR",
  "OBSERVER",
  "TASK",
  "TASK_REMINDER",
];

export function isOptionalCategory(category: NotificationCategory): boolean {
  return NOTIFICATION_CATEGORY_META[category].optional;
}

/** Ruta del Campus a la que lleva el botón del correo (el detalle se ve tras iniciar sesión). */
export const NOTIFICATION_LINK_PATH: Record<NotificationCategory, string> = {
  CIRCULAR: "/siga/agenda",
  ANNOUNCEMENT: "/siga/agenda",
  OBSERVER: "/siga/observador",
  TASK: "/aula/tareas",
  TASK_REMINDER: "/aula/tareas",
};

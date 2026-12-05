import { PLATFORM_SPACES } from "@/modules/core/brand/config";
import type { Role } from "./roles";

/**
 * Mapa de navegación del Campus por rol. Archivo puro (se envía al cliente solo
 * la lista ya filtrada para el rol en sesión).
 */

export type NavIcon =
  | "home"
  | "courses"
  | "tasks"
  | "grades"
  | "reportCards"
  | "observer"
  | "attendance"
  | "agenda"
  | "billing"
  | "structure"
  | "users"
  | "enrollment"
  | "migration"
  | "badges"
  | "finalReport"
  | "courseReview"
  | "admissionPayments"
  | "pensions"
  | "simat"
  | "paymentSettings"
  | "credentials"
  | "mailLog";

export type NavSection = "inicio" | "aula" | "siga" | "admin";

export const NAV_SECTION_LABELS: Record<NavSection, string> = {
  inicio: "Inicio",
  aula: PLATFORM_SPACES.aula.name,
  siga: PLATFORM_SPACES.siga.name,
  admin: PLATFORM_SPACES.admin.name,
};

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: NavIcon;
  section: NavSection;
  /** Fase del plan en la que se habilita (PLAN_MIGRACION_Y_FASES.md). */
  phase: 1 | 2 | 3 | 4 | 5;
  roles: readonly Role[];
  /** Nombre corto para pestañas y barra móvil. */
  short: string;
  /** Palabras clave adicionales para el buscador Ctrl+K. */
  keywords?: string;
}

/**
 * Módulos publicados. Se habilitan uno a uno al terminar cada pantalla (no por
 * fase completa), para no mostrar nunca rutas a medio construir.
 */
export const RELEASED_MODULES: ReadonlySet<string> = new Set([
  "dashboard",
  "courses",
  "tasks",
  "grades",
  "reportCards",
  "observer",
  "attendance",
  "agenda",
  "billing",
  "structure",
  "users",
  "enrollment",
  "migration",
  "finalReport",
  "badges",
  "courseReview",
  "admissionPayments",
  "pensions",
  "simat",
  "paymentSettings",
  "credentials",
  "mailLog",
]);

const ALL: readonly Role[] = ["STUDENT", "GUARDIAN", "TEACHER", "COORDINATOR", "ADMIN"];

export const NAV_ITEMS: readonly NavItem[] = [
  { key: "dashboard", label: "Inicio", short: "Inicio", href: "/dashboard", icon: "home", section: "inicio", phase: 1, roles: ALL, keywords: "panel resumen" },

  { key: "courses", label: "Mis cursos", short: "Cursos", href: "/aula", icon: "courses", section: "aula", phase: 3, roles: ["STUDENT", "GUARDIAN", "TEACHER"], keywords: "asignaturas materias aula virtual" },
  { key: "tasks", label: "¿Qué tareas tengo?", short: "Tareas", href: "/aula/tareas", icon: "tasks", section: "aula", phase: 3, roles: ["STUDENT", "GUARDIAN"], keywords: "entregas pendientes" },
  { key: "courseReview", label: "Seguimiento de cursos", short: "Seguimiento", href: "/aula/seguimiento", icon: "courseReview", section: "aula", phase: 3, roles: ["COORDINATOR", "ADMIN"], keywords: "docentes cumplimiento contenido personalización cargue notas logros" },
  { key: "badges", label: "Insignias", short: "Insignias", href: "/aula/insignias", icon: "badges", section: "aula", phase: 3, roles: ["STUDENT", "GUARDIAN"], keywords: "logros medallas premios racha" },

  { key: "grades", label: "Calificaciones", short: "Notas", href: "/siga/calificaciones", icon: "grades", section: "siga", phase: 2, roles: ALL, keywords: "notas planilla siee" },
  { key: "reportCards", label: "Boletines", short: "Boletines", href: "/siga/boletines", icon: "reportCards", section: "siga", phase: 2, roles: ALL, keywords: "certificados qr periodo" },
  { key: "finalReport", label: "Boletín final del año", short: "Final del año", href: "/siga/boletines/final", icon: "finalReport", section: "siga", phase: 2, roles: ["STUDENT", "GUARDIAN", "COORDINATOR", "ADMIN"], keywords: "informe anual promoción aprobó reprobó definitiva" },
  { key: "observer", label: "Observador", short: "Observador", href: "/siga/observador", icon: "observer", section: "siga", phase: 2, roles: ALL, keywords: "convivencia anotaciones descargos" },
  { key: "attendance", label: "Asistencia", short: "Asistencia", href: "/siga/asistencia", icon: "attendance", section: "siga", phase: 2, roles: ALL, keywords: "llamado a lista excusas fallas" },
  { key: "agenda", label: "Agenda y circulares", short: "Circulares", href: "/siga/agenda", icon: "agenda", section: "siga", phase: 2, roles: ALL, keywords: "comunicados calendario eventos avisos" },
  { key: "billing", label: "Cartera y pagos", short: "Cartera", href: "/siga/cartera", icon: "billing", section: "siga", phase: 4, roles: ["GUARDIAN", "ADMIN"], keywords: "pensiones recibos paz y salvo" },

  { key: "structure", label: "Estructura académica", short: "Estructura", href: "/admin/estructura", icon: "structure", section: "admin", phase: 2, roles: ["COORDINATOR", "ADMIN"], keywords: "años periodos grados grupos asignaturas" },
  { key: "users", label: "Usuarios y roles", short: "Usuarios", href: "/admin/usuarios", icon: "users", section: "admin", phase: 2, roles: ["ADMIN"], keywords: "estudiantes docentes acudientes" },
  { key: "enrollment", label: "Matrículas 2027", short: "Solicitudes", href: "/admin/matriculas", icon: "enrollment", section: "admin", phase: 4, roles: ["COORDINATOR", "ADMIN"], keywords: "admisiones documentos solicitudes formalizar" },
  { key: "credentials", label: "Credenciales", short: "Credenciales", href: "/admin/credenciales", icon: "credentials", section: "admin", phase: 4, roles: ["ADMIN"], keywords: "usuario contraseña clave fichas imprimir exportar inicio de año estudiantes docentes acceso" },
  { key: "admissionPayments", label: "Pagos de matrícula", short: "Pagos", href: "/admin/matriculas/pagos", icon: "admissionPayments", section: "admin", phase: 4, roles: ["ADMIN"], keywords: "recaudo tesorería pensiones verificar soporte comprobante" },
  { key: "pensions", label: "Cobro mensual de pensiones", short: "Pensiones", href: "/admin/matriculas/pensiones", icon: "pensions", section: "admin", phase: 4, roles: ["ADMIN"], keywords: "cobro mes recordatorio whatsapp mora vencidas recaudo" },
  { key: "simat", label: "Registro SIMAT", short: "SIMAT", href: "/admin/matriculas/simat", icon: "simat", section: "admin", phase: 4, roles: ["ADMIN"], keywords: "ministerio reporte matrícula cargue masivo anexo" },
  { key: "paymentSettings", label: "Medios de pago", short: "Medios de pago", href: "/admin/medios-de-pago", icon: "paymentSettings", section: "admin", phase: 4, roles: ["ADMIN"], keywords: "llave bre-b nequi pse cuenta bancaria wompi" },
  { key: "mailLog", label: "Bitácora de correos", short: "Correos", href: "/admin/notificaciones", icon: "mailLog", section: "admin", phase: 4, roles: ["COORDINATOR", "ADMIN"], keywords: "avisos enviados fallidos reintentar acudientes email notificaciones" },
  { key: "migration", label: "Migración de datos", short: "Migración", href: "/admin/migracion", icon: "migration", section: "admin", phase: 5, roles: ["ADMIN"], keywords: "importar moodle siga exportar" },
];

/**
 * Navegación de 4 destinos por rol (docs/PROPUESTA_UX_NAVEGACION_Y_AULA.md).
 * Cada módulo vive en UN solo destino; dentro del destino se navega con
 * pestañas. Así nadie ve más de 4 opciones principales y nada se pierde.
 */
export interface NavGroupDef {
  /** Rótulo corto del grupo (p. ej. «Admisiones», «Finanzas»). */
  label: string;
  items: readonly string[];
}

export interface NavDestinationDef {
  key: string;
  label: string;
  /** Rótulo corto para la barra inferior móvil (si `label` es largo). */
  short?: string;
  icon: NavIcon;
  /** Módulos del destino; en destinos grandes se agrupan para escanearlos rápido. */
  items: readonly string[] | readonly NavGroupDef[];
}

export const DESTINATIONS: Record<Role, readonly NavDestinationDef[]> = {
  STUDENT: [
    { key: "inicio", label: "Inicio", icon: "home", items: ["dashboard"] },
    { key: "clases", label: "Mis clases", icon: "courses", items: ["courses", "tasks"] },
    { key: "progreso", label: "Mi progreso", icon: "grades", items: ["grades", "reportCards", "finalReport", "badges"] },
    { key: "avisos", label: "Avisos", icon: "agenda", items: ["agenda", "attendance", "observer"] },
  ],
  GUARDIAN: [
    { key: "inicio", label: "Inicio", icon: "home", items: ["dashboard", "agenda"] },
    { key: "estudio", label: "Estudio", icon: "grades", items: ["grades", "reportCards", "finalReport", "tasks", "courses", "badges"] },
    { key: "convivencia", label: "Asistencia", icon: "attendance", items: ["attendance", "observer"] },
    { key: "pagos", label: "Pagos", icon: "billing", items: ["billing"] },
  ],
  TEACHER: [
    { key: "hoy", label: "Hoy", icon: "home", items: ["dashboard", "agenda"] },
    { key: "clases", label: "Mis clases", icon: "courses", items: ["courses", "grades", "reportCards"] },
    { key: "asistencia", label: "Asistencia", icon: "attendance", items: ["attendance"] },
    { key: "observador", label: "Observador", icon: "observer", items: ["observer"] },
  ],
  COORDINATOR: [
    { key: "resumen", label: "Resumen", icon: "home", items: ["dashboard", "agenda", "mailLog"] },
    {
      key: "academico",
      label: "Académico",
      icon: "grades",
      items: [
        { label: "Seguimiento", items: ["courseReview", "grades", "reportCards", "finalReport"] },
        { label: "Convivencia", items: ["attendance", "observer"] },
      ],
    },
    { key: "estructura", label: "Estructura", icon: "structure", items: ["structure"] },
    { key: "matriculas", label: "Matrículas", icon: "enrollment", items: ["enrollment"] },
  ],
  ADMIN: [
    { key: "resumen", label: "Resumen", icon: "home", items: ["dashboard", "agenda", "mailLog"] },
    {
      key: "academico",
      label: "Académico",
      icon: "grades",
      items: [
        { label: "Seguimiento", items: ["courseReview", "grades", "reportCards", "finalReport"] },
        { label: "Convivencia", items: ["attendance", "observer"] },
      ],
    },
    {
      key: "matriculas",
      label: "Matrículas y pagos",
      short: "Matrículas",
      icon: "enrollment",
      items: [
        { label: "Admisiones", items: ["enrollment", "admissionPayments", "simat"] },
        { label: "Finanzas", items: ["pensions", "billing", "paymentSettings"] },
      ],
    },
    {
      key: "sistema",
      label: "Sistema",
      icon: "structure",
      items: [
        { label: "Cuentas", items: ["users", "credentials"] },
        { label: "Plataforma", items: ["structure", "migration"] },
      ],
    },
  ],
};

export interface ResolvedNavItem extends NavItem {
  available: boolean;
  /** Grupo dentro del destino (solo en destinos agrupados). */
  group?: string;
}

export function getNavigation(role: Role): ResolvedNavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role)).map((item) => ({
    ...item,
    available: RELEASED_MODULES.has(item.key),
  }));
}

export interface ResolvedDestination {
  key: string;
  label: string;
  short: string;
  icon: NavIcon;
  /** Primera subsección disponible: a donde lleva el destino. */
  href: string;
  items: ResolvedNavItem[];
}

export function flattenItems(items: NavDestinationDef["items"]): { key: string; group?: string }[] {
  return items.flatMap((entry) =>
    typeof entry === "string" ? [{ key: entry }] : entry.items.map((key) => ({ key, group: entry.label })),
  );
}

/** Destinos del rol con solo los módulos publicados (los vacíos se omiten). */
export function getDestinations(role: Role, navigation: readonly ResolvedNavItem[]): ResolvedDestination[] {
  return DESTINATIONS[role].flatMap((dest) => {
    const items = flattenItems(dest.items).flatMap(({ key, group }) => {
      const item = navigation.find((nav) => nav.key === key && nav.available);
      return item ? [group ? { ...item, group } : item] : [];
    });
    const first = items[0];
    return first
      ? [{ key: dest.key, label: dest.label, short: dest.short ?? dest.label, icon: dest.icon, href: first.href, items }]
      : [];
  });
}

/** Parte los módulos del destino en sus grupos, en orden (un solo grupo sin rótulo si no tiene). */
export function groupItems<T extends { group?: string }>(items: readonly T[]): { label?: string; items: T[] }[] {
  const groups: { label?: string; items: T[] }[] = [];
  for (const item of items) {
    const current = groups.at(-1);
    if (current && current.label === item.group) current.items.push(item);
    else groups.push({ label: item.group, items: [item] });
  }
  return groups;
}

/** Coincidencia más específica de la ruta (p. ej. `/siga/boletines/final` gana a `/siga/boletines`). */
export function findActiveItem<T extends { href: string }>(items: readonly T[], pathname: string): T | null {
  let best: T | null = null;
  for (const item of items) {
    const matches = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (matches && (!best || item.href.length > best.href.length)) best = item;
  }
  return best;
}

export function findActiveDestination(
  destinations: readonly ResolvedDestination[],
  pathname: string,
): ResolvedDestination | null {
  const active = findActiveItem(
    destinations.flatMap((d) => d.items),
    pathname,
  );
  return active ? (destinations.find((d) => d.items.includes(active)) ?? null) : null;
}


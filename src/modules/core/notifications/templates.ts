import { CAMPUS_BRAND } from "@/modules/core/brand/config";
import { NOTIFICATION_LINK_PATH, isOptionalCategory, type NotificationCategory } from "./categories";
import { joinNames } from "./recipients";

/**
 * Plantillas de correo para acudientes (archivo puro).
 *
 * Ley 1581: el cuerpo solo dice QUÉ tipo de aviso hay y para cuál hijo (nombre de
 * pila). Nunca incluye la descripción de una anotación, notas, diagnósticos ni datos
 * de contacto; el detalle se consulta en el Campus tras iniciar sesión.
 */
export interface NotificationPayload {
  recipientName: string;
  childFirstNames: string[];
  /** Asunto de la circular/aviso o título de la tarea. Nunca el texto de una anotación. */
  title?: string;
  subjectName?: string;
  /** ISO-8601 de la fecha límite de la tarea. */
  dueDate?: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const NAVY = "#0f1747";
const COBALT = "#303296";
const INK = "#1e2436";
const MUTED = "#525c70";
const LINE = "#e2e8f0";
const CLOUD = "#f4f8ff";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Evita saltos de línea o textos larguísimos en el asunto (inyección de cabeceras). */
function cleanLine(value: string, max = 120): string {
  const line = value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

export function formatDueDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Bogota",
  }).format(date);
}

interface Copy {
  subject: string;
  heading: string;
  paragraphs: string[];
  cta: string;
}

function buildCopy(category: NotificationCategory, payload: NotificationPayload): Copy {
  const children = joinNames(payload.childFirstNames.map((n) => cleanLine(n, 40)));
  const forChildren = children ? ` de ${children}` : "";
  const title = payload.title ? cleanLine(payload.title) : "";
  const subjectName = payload.subjectName ? cleanLine(payload.subjectName, 60) : "";
  const due = payload.dueDate ? formatDueDate(payload.dueDate) : "";
  // Las familias entran al Campus con el usuario del estudiante (no hay cuenta de acudiente).
  const withAccount = `con el usuario de ${children || "su hijo(a)"}`;

  switch (category) {
    case "CIRCULAR":
      return {
        subject: title ? `Nueva circular: ${title}` : "Nueva circular del Liceo Lunita",
        heading: "Hay una nueva circular",
        paragraphs: [
          `El ${CAMPUS_BRAND.institution} publicó una circular para la comunidad${forChildren}${title ? `: «${title}».` : "."}`,
          `Ingrese al Campus ${withAccount} para leerla completa.`,
        ],
        cta: "Leer la circular",
      };
    case "ANNOUNCEMENT":
      return {
        subject: title ? `Aviso importante: ${title}` : "Aviso importante del Liceo Lunita",
        heading: "Aviso importante del colegio",
        paragraphs: [
          `Rectoría, Secretaría o Coordinación enviaron un aviso importante para las familias${forChildren}${title ? `: «${title}».` : "."}`,
          `Ingrese al Campus ${withAccount} para leer el mensaje completo.`,
        ],
        cta: "Ver el aviso",
      };
    case "OBSERVER":
      return {
        subject: children
          ? `Nueva anotación en el Observador de ${children}`
          : "Nueva anotación en el Observador del estudiante",
        heading: "Nueva anotación en el Observador",
        paragraphs: [
          `Se registró una nueva anotación en el Observador del estudiante${forChildren}.`,
          `Por protección de datos personales (Ley 1581 de 2012), el detalle solo puede consultarse en el Campus, ingresando ${withAccount}.`,
        ],
        cta: "Ver el Observador",
      };
    case "TASK":
      return {
        subject: `Nueva tarea${subjectName ? ` de ${subjectName}` : ""}${children ? ` para ${children}` : ""}`,
        heading: "Nueva tarea en el Aula Virtual",
        paragraphs: [
          `Se publicó una tarea${subjectName ? ` de ${subjectName}` : ""}${children ? ` para ${children}` : ""}${title ? `: «${title}».` : "."}`,
          due ? `Fecha límite de entrega: ${due}.` : "Esta tarea no tiene fecha límite.",
          `Puede ver las instrucciones en el Campus ${withAccount}.`,
        ],
        cta: "Ver las tareas",
      };
    case "TASK_REMINDER":
      return {
        subject: `Recordatorio: tarea${subjectName ? ` de ${subjectName}` : ""} próxima a vencer`,
        heading: "Una tarea vence pronto",
        paragraphs: [
          `Le recordamos que la tarea${title ? ` «${title}»` : ""}${subjectName ? ` de ${subjectName}` : ""}${children ? ` (${children})` : ""} vence${due ? ` el ${due}` : " pronto"}.`,
          "Si ya fue entregada, puede ignorar este mensaje.",
        ],
        cta: "Ver las tareas",
      };
  }
}

export interface RenderOptions {
  /** URL pública del Campus; nula omite los enlaces. */
  baseUrl: string | null;
  /**
   * Llave del enlace personal de preferencias (`/avisos/preferencias/<llave>`): permite
   * elegir qué avisos recibir sin iniciar sesión, porque las familias no tienen cuenta propia.
   */
  preferencesToken?: string;
}

/**
 * Compone el correo en texto y HTML accesible (idioma es-CO, contraste AA, botón
 * con texto descriptivo y versión en texto plano).
 */
export function renderNotificationEmail(
  category: NotificationCategory,
  payload: NotificationPayload,
  options: RenderOptions,
): RenderedEmail {
  const { baseUrl, preferencesToken } = options;
  const copy = buildCopy(category, payload);
  const link = baseUrl ? `${baseUrl}${NOTIFICATION_LINK_PATH[category]}` : null;
  const preferencesLink =
    baseUrl && preferencesToken ? `${baseUrl}/avisos/preferencias/${encodeURIComponent(preferencesToken)}` : null;
  const greeting = `Hola, ${cleanLine(payload.recipientName, 60) || "familia"}.`;
  const footer = [
    `Recibe este correo porque es acudiente registrado en el ${CAMPUS_BRAND.institution}.`,
    isOptionalCategory(category)
      ? preferencesLink
        ? "Puede elegir qué avisos recibir con su enlace personal, sin iniciar sesión."
        : "Para dejar de recibir este tipo de avisos, entre al Campus con el usuario del estudiante y abra «Avisos por correo»."
      : "Los avisos importantes del colegio se envían siempre.",
  ].join(" ");

  const text = [
    greeting,
    "",
    ...copy.paragraphs.flatMap((p) => [p, ""]),
    link ? `${copy.cta}: ${link}` : `Ingrese al ${CAMPUS_BRAND.name} con el usuario de su hijo(a) para ver el detalle.`,
    "",
    "—",
    `${CAMPUS_BRAND.institution} · ${CAMPUS_BRAND.name}`,
    footer,
    preferencesLink ? `Elegir qué avisos recibir: ${preferencesLink}` : "",
    "Este es un mensaje automático; por favor no lo responda.",
  ]
    .join("\n")
    .trimEnd();

  const paragraphsHtml = copy.paragraphs
    .map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:${INK};">${escapeHtml(p)}</p>`)
    .join("");
  const buttonHtml = link
    ? `<p style="margin:22px 0 6px;"><a href="${escapeHtml(link)}" style="display:inline-block;background:${NAVY};color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:12px 22px;border-radius:10px;">${escapeHtml(copy.cta)}</a></p><p style="margin:0 0 4px;font-size:13px;color:${MUTED};">Si el botón no funciona, copie este enlace: <a href="${escapeHtml(link)}" style="color:${COBALT};">${escapeHtml(link)}</a></p>`
    : `<p style="margin:18px 0 0;font-size:15px;color:${INK};">Ingrese al ${escapeHtml(CAMPUS_BRAND.name)} con el usuario de su hijo(a) para ver el detalle.</p>`;
  const preferencesHtml = preferencesLink
    ? ` <a href="${escapeHtml(preferencesLink)}" style="color:${COBALT};">Elegir qué avisos recibir</a>.`
    : "";

  const html = `<!doctype html>
<html lang="es-CO">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(copy.subject)}</title></head>
<body style="margin:0;padding:0;background:${CLOUD};font-family:Inter,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CLOUD};padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:12px;">
<tr><td style="padding:20px 28px;border-bottom:1px solid ${LINE};">
<p style="margin:0;font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${COBALT};">${escapeHtml(CAMPUS_BRAND.institution)}</p>
</td></tr>
<tr><td style="padding:24px 28px 28px;">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${NAVY};">${escapeHtml(copy.heading)}</h1>
<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:${INK};">${escapeHtml(greeting)}</p>
${paragraphsHtml}
${buttonHtml}
</td></tr>
<tr><td style="padding:16px 28px 22px;border-top:1px solid ${LINE};">
<p style="margin:0;font-size:13px;line-height:1.5;color:${MUTED};">${escapeHtml(footer)}${preferencesHtml} Este es un mensaje automático; por favor no lo responda.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject: cleanLine(copy.subject, 140), text, html };
}

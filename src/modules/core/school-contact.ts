/**
 * Contacto oficial del colegio (mismo dato del sitio web: prototipo-pagina-web…/src/data/site.ts).
 * Si cambia allí, cámbielo aquí también.
 */
export const SCHOOL_WHATSAPP = "573134320295";
export const SCHOOL_PHONE_DISPLAY = "313 432 0295";

export function schoolWhatsAppUrl(text: string): string {
  return `https://wa.me/${SCHOOL_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

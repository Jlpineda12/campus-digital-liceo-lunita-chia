import { NOTIFICATION_CATEGORY_ORDER, isOptionalCategory, type NotificationCategory } from "./categories";

export interface PreferenceItem {
  category: NotificationCategory;
  emailEnabled: boolean;
  optional: boolean;
}

export interface StoredPreferenceRow {
  userId: string;
  category: NotificationCategory;
  emailEnabled: boolean;
}

/**
 * Une las preferencias de uno o varios acudientes en una sola vista. La familia entra
 * con la cuenta del estudiante y guarda las mismas casillas para todos sus acudientes,
 * así que una categoría se muestra marcada solo si TODOS la reciben (sin fila = activa).
 * Las categorías obligatorias siempre aparecen marcadas.
 */
export function combinePreferences(ownerIds: readonly string[], rows: readonly StoredPreferenceRow[]): PreferenceItem[] {
  const owners = new Set(ownerIds);
  const disabled = new Set<NotificationCategory>();
  for (const row of rows) {
    if (owners.has(row.userId) && !row.emailEnabled) disabled.add(row.category);
  }
  return NOTIFICATION_CATEGORY_ORDER.map((category) => {
    const optional = isOptionalCategory(category);
    return { category, optional, emailEnabled: optional ? !disabled.has(category) : true };
  });
}

/**
 * Oculta parte del correo del acudiente cuando se muestra en la cuenta del estudiante
 * (la puede usar el menor): «ma***@correo.co». Basta para que la familia lo reconozca.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  const local = email.slice(0, at);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***${email.slice(at)}`;
}

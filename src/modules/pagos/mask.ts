/**
 * Nombre enmascarado para el portal público (Ley 1581): primer nombre + inicial
 * del primer apellido. «María José Gómez Peña» → «María G.». Archivo puro.
 */
export function maskStudentName(firstName: string, lastName: string): string {
  const first = firstName.trim().split(/\s+/)[0] ?? "";
  const initial = lastName.trim().charAt(0).toLocaleUpperCase("es-CO");
  return [first, initial ? `${initial}.` : ""].filter(Boolean).join(" ") || "Estudiante";
}

/**
 * Correo enmascarado para indicar a dónde se envió el código sin revelarlo:
 * «laura.gomez@gmail.com» → «la•••••••@gmail.com». Archivo puro.
 */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  if (!local || !domain) return "tu correo registrado";
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${"•".repeat(Math.max(3, Math.min(8, local.length - visible.length)))}@${domain}`;
}

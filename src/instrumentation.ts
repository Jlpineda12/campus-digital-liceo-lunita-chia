/**
 * Verificaciones de arranque del servidor. Un error aquí impide iniciar la app.
 */
export function register(): void {
  if (process.env.NODE_ENV === "production" && process.env.DEMO_LOGIN_ENABLED === "true") {
    throw new Error(
      "DEMO_LOGIN_ENABLED=true no está permitido en producción: daría acceso sin contraseña a cuentas semilla.",
    );
  }
  // Sin esta llave fallan el segundo paso al ingresar, el expediente de matrícula y las
  // credenciales temporales. Mejor no arrancar que fallarle a una familia a mitad del proceso.
  if (process.env.NODE_ENV === "production" && (process.env.CREDENTIALS_ENCRYPTION_KEY?.trim().length ?? 0) < 32) {
    throw new Error("Falta CREDENTIALS_ENCRYPTION_KEY (mínimo 32 caracteres) en producción.");
  }
}

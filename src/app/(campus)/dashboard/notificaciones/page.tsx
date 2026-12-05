import { Mail, ShieldCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { NotificationPreferencesForm } from "@/components/notifications/NotificationPreferencesForm";
import { requirePermission } from "@/modules/core/auth/guards";
import { maskEmail } from "@/modules/core/notifications/preferences";
import { getCombinedPreferences, getPreferenceOwners } from "@/modules/core/notifications/queries";

export const metadata: Metadata = { title: "Avisos por correo" };

/**
 * Preferencias de avisos por correo de la familia. Las familias entran con la cuenta del
 * estudiante: aquí eligen qué avisos llegan al correo de sus acudientes vinculados.
 */
export default async function NotificationPreferencesPage() {
  const actor = await requirePermission("notifications.preferences");
  const owners = await getPreferenceOwners(actor.id, actor.role);
  const items = await getCombinedPreferences(owners.map((o) => o.userId));
  const isStudent = actor.role === "STUDENT";
  const withEmail = owners.filter((o) => o.email);
  const withoutEmail = owners.filter((o) => !o.email);

  return (
    <div className="grid max-w-3xl gap-6">
      <header>
        <p className="kicker">Mi cuenta · Familia</p>
        <h1 className="mt-1 text-step-3">Avisos por correo</h1>
        <p className="mt-1 text-sm text-muted">
          {isStudent
            ? `Elija qué avisos del colegio llegan al correo de los acudientes de ${actor.firstName}. Todo seguirá disponible en el Campus.`
            : "Elija qué avisos quiere recibir en su correo. Siempre podrá ver todo en el Campus."}
        </p>
      </header>

      {owners.length === 0 ? (
        <section aria-label="Acudientes" className="card flex items-start gap-3">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-orange-solid" aria-hidden />
          <p className="text-sm text-ink-2">
            Esta cuenta no tiene acudientes registrados, así que el colegio no puede enviar avisos por correo. Solicite a
            Secretaría que los registre.
          </p>
        </section>
      ) : (
        <>
          <section aria-label="Correos de destino" className="card grid gap-2.5">
            {withEmail.length > 0 && (
              <div className="flex items-start gap-3">
                <Mail className="mt-0.5 size-5 shrink-0 text-cobalt" aria-hidden />
                <div className="grid gap-1 text-sm text-ink-2">
                  <p>Los avisos llegan a:</p>
                  <ul className="grid gap-0.5">
                    {withEmail.map((o) => (
                      <li key={o.userId}>
                        <strong className="text-navy">{o.firstName}</strong>{" "}
                        <span className="text-muted">({isStudent ? maskEmail(o.email!) : o.email})</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-muted">Si necesita cambiar un correo, comuníquese con Secretaría.</p>
                </div>
              </div>
            )}
            {withoutEmail.length > 0 && (
              <div className="flex items-start gap-3">
                <TriangleAlert className="mt-0.5 size-5 shrink-0 text-orange-solid" aria-hidden />
                <p className="text-sm text-ink-2">
                  {withoutEmail.map((o) => o.firstName).join(", ")}{" "}
                  {withoutEmail.length === 1 ? "no tiene" : "no tienen"} correo registrado y no recibirá avisos.
                  Solicite a Secretaría que lo agregue.
                </p>
              </div>
            )}
          </section>

          <section aria-labelledby="prefs-title" className="card grid gap-4">
            <div>
              <h2 id="prefs-title" className="text-base font-bold text-navy">
                Avisos que llegan por correo
              </h2>
              {owners.length > 1 && (
                <p className="mt-1 text-sm text-muted">Las casillas se aplican a todos los acudientes de la lista.</p>
              )}
            </div>
            <NotificationPreferencesForm items={items} />
          </section>
        </>
      )}

      <p className="flex items-start gap-2 text-xs text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
        Protección de datos (Ley 1581 de 2012): los correos solo informan que hay algo nuevo y enlazan al Campus. Las
        anotaciones, notas y demás datos del estudiante se consultan únicamente tras iniciar sesión.
      </p>
    </div>
  );
}

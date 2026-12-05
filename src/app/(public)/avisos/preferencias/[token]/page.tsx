import { Link2Off, Mail, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { PublicFrame } from "@/components/layout/PublicFrame";
import { NotificationPreferencesForm } from "@/components/notifications/NotificationPreferencesForm";
import { IconBubble } from "@/components/ui/IconBubble";
import { getNotificationPreferences, resolvePreferenceLink } from "@/modules/core/notifications/queries";

export const metadata: Metadata = { title: "Avisos por correo", robots: { index: false, follow: false } };

/**
 * Enlace personal de cada correo para elegir qué avisos recibir. No exige sesión:
 * las familias entran al Campus con el usuario del estudiante, no con una cuenta propia.
 * Solo muestra el nombre de pila del acudiente y sus casillas (nada del menor).
 */
export default async function PreferenceLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const owner = await resolvePreferenceLink(token);

  if (!owner) {
    return (
      <PublicFrame narrow>
        <div className="card card-lg grid gap-4">
          <div className="flex items-start gap-4">
            <IconBubble tone="orange">
              <Link2Off />
            </IconBubble>
            <div>
              <h1 className="text-step-2">Enlace no válido</h1>
              <p className="mt-1 text-sm text-muted">
                Este enlace venció o no existe. Abra el enlace «Elegir qué avisos recibir» de un correo reciente del
                colegio, o comuníquese con Secretaría.
              </p>
            </div>
          </div>
        </div>
      </PublicFrame>
    );
  }

  const items = await getNotificationPreferences(owner.userId);

  return (
    <PublicFrame narrow>
      <div className="card card-lg grid gap-5">
        <div className="flex items-start gap-4">
          <IconBubble tone="blue">
            <Mail />
          </IconBubble>
          <div>
            <h1 className="text-step-2">Avisos por correo</h1>
            <p className="mt-1 text-sm text-muted">
              Hola, {owner.firstName}. Elija qué avisos del colegio quiere recibir. Todo seguirá disponible en el
              Campus.
            </p>
          </div>
        </div>
        <NotificationPreferencesForm items={items} token={token} />
        <p className="flex items-start gap-2 text-xs text-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
          Este enlace es personal: no lo reenvíe. Los correos solo informan que hay algo nuevo; el detalle se consulta
          en el Campus (Ley 1581 de 2012).
        </p>
      </div>
    </PublicFrame>
  );
}

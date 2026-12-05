import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RetryDeliveriesButton } from "@/components/notifications/RetryDeliveriesButton";
import { Chip } from "@/components/ui/Chip";
import { cx } from "@/components/ui/cx";
import { pillButtonClass } from "@/components/ui/PillButton";
import type { Tone } from "@/modules/core/auth/roles";
import { requirePermission } from "@/modules/core/auth/guards";
import { NOTIFICATION_CATEGORY_META } from "@/modules/core/notifications/categories";
import { listDeliveryLog, type RecentDelivery } from "@/modules/core/notifications/queries";

export const metadata: Metadata = { title: "Bitácora de correos" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const single = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const STATUS_META: Record<RecentDelivery["status"], { label: string; tone: Tone }> = {
  SENT: { label: "Enviado", tone: "green" },
  PENDING: { label: "En cola", tone: "sky" },
  FAILED: { label: "Fallido", tone: "red" },
  SKIPPED: { label: "Omitido", tone: "yellow" },
};
const STATUS_ORDER: RecentDelivery["status"][] = ["SENT", "PENDING", "FAILED", "SKIPPED"];

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Bogota",
});

function href(params: { estado?: string; pagina?: number }): string {
  const qs = new URLSearchParams();
  if (params.estado) qs.set("estado", params.estado);
  if (params.pagina && params.pagina > 1) qs.set("pagina", String(params.pagina));
  const str = qs.toString();
  return str ? `/admin/notificaciones?${str}` : "/admin/notificaciones";
}

/** Bitácora de avisos por correo a acudientes (últimos 30 días). */
export default async function NotificationLogPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePermission("notifications.log");
  const params = await searchParams;
  const rawStatus = single(params.estado);
  const status = STATUS_ORDER.find((s) => s === rawStatus);
  const rawPage = Number(single(params.pagina));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const log = await listDeliveryLog({ page, status });
  const totalPages = Math.max(1, Math.ceil(log.totalItems / log.pageSize));

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="kicker">Resumen · Comunicación con familias</p>
          <h1 className="mt-1 text-step-3">Bitácora de correos</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Avisos enviados a acudientes por circulares, Observador, tareas y avisos importantes en los últimos 30
            días. Para enviar un aviso importante, publique una circular en la Agenda y márquela como «aviso
            importante».
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/siga/agenda" className={pillButtonClass({ variant: "navy", size: "sm" })}>
            Ir a la Agenda
          </Link>
          <RetryDeliveriesButton disabled={log.totals.FAILED === 0 && log.totals.PENDING === 0} />
        </div>
      </header>

      <nav aria-label="Filtrar por estado" className="flex flex-wrap gap-2">
        <Link
          href={href({})}
          aria-current={!status ? "page" : undefined}
          className={cx(
            "rounded-control border px-3 py-1.5 text-sm font-semibold no-underline",
            !status ? "border-navy bg-navy text-white" : "border-line-2 bg-white text-navy hover:bg-cloud",
          )}
        >
          Todos ({log.totals.SENT + log.totals.PENDING + log.totals.FAILED + log.totals.SKIPPED})
        </Link>
        {STATUS_ORDER.map((s) => (
          <Link
            key={s}
            href={href({ estado: s })}
            aria-current={status === s ? "page" : undefined}
            className={cx(
              "rounded-control border px-3 py-1.5 text-sm font-semibold no-underline",
              status === s ? "border-navy bg-navy text-white" : "border-line-2 bg-white text-navy hover:bg-cloud",
            )}
          >
            {STATUS_META[s].label} ({log.totals[s]})
          </Link>
        ))}
      </nav>

      <section aria-label="Envíos" className="card overflow-hidden p-0">
        {log.items.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">No hay envíos registrados con este filtro.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <caption className="sr-only">Envíos de avisos por correo a acudientes</caption>
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted uppercase">
                  <th scope="col" className="px-4 py-2.5 font-bold">Fecha</th>
                  <th scope="col" className="px-3 py-2.5 font-bold">Acudiente</th>
                  <th scope="col" className="px-3 py-2.5 font-bold">Tipo de aviso</th>
                  <th scope="col" className="px-3 py-2.5 font-bold">Originado por</th>
                  <th scope="col" className="px-4 py-2.5 font-bold">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {log.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3 whitespace-nowrap text-ink-2 tabular">
                      {dateFormat.format(item.createdAt)}
                    </td>
                    <td className="px-3 py-3">
                      <span className="block font-semibold text-navy">{item.recipientName}</span>
                      <span className="block text-xs text-muted">{item.recipientEmail ?? "Sin correo"}</span>
                    </td>
                    <td className="px-3 py-3 text-ink-2">{NOTIFICATION_CATEGORY_META[item.category].label}</td>
                    <td className="px-3 py-3 text-ink-2">{item.actorName ?? "Automático"}</td>
                    <td className="px-4 py-3">
                      <Chip tone={STATUS_META[item.status].tone}>{STATUS_META[item.status].label}</Chip>
                      {item.lastError && <span className="mt-1 block text-xs text-muted">{item.lastError}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {totalPages > 1 && (
        <nav aria-label="Paginación" className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted">
            Página {log.page} de {totalPages}
          </span>
          <span className="flex gap-2">
            {log.page > 1 && (
              <Link href={href({ estado: status, pagina: log.page - 1 })} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                <ChevronLeft aria-hidden /> Anterior
              </Link>
            )}
            {log.page < totalPages && (
              <Link href={href({ estado: status, pagina: log.page + 1 })} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                Siguiente <ChevronRight aria-hidden />
              </Link>
            )}
          </span>
        </nav>
      )}
    </div>
  );
}

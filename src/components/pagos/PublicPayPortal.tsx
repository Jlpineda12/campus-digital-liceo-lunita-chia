"use client";

import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  Clock3,
  KeyRound,
  Landmark,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserRound,
} from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { BILLING_STATUS_META, formatCop } from "@/modules/matriculas/catalog";
import type { PublicChargeView } from "@/modules/pagos/public-account";
import {
  endPublicPaySessionAction,
  refreshPublicStatementAction,
  reportPublicChargePaymentAction,
  requestPublicPayCodeAction,
  startPublicChargeCheckoutAction,
  verifyPublicPayCodeAction,
  type PublicAccessState,
} from "@/modules/pagos/public-actions";
import { payableRun } from "@/modules/siga/cartera/multi-month-rules";
import type { FamilyPaymentOptions } from "@/modules/siga/cartera/payment-methods";
import { FamilyPayPanel, PseMark } from "./FamilyPayPanel";

const dueFmt = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const formatDue = (iso: string) => dueFmt.format(new Date(`${iso}T12:00:00Z`));
const RESEND_COOLDOWN_S = 60;

const STEPS = [
  { label: "Identificación", short: "Datos" },
  { label: "Verificación", short: "Código" },
  { label: "Pago", short: "Pago" },
] as const;

function Stepper({ current }: { current: 0 | 1 | 2 }) {
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Pasos para pagar">
      {STEPS.map(({ label, short }, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} aria-current={active ? "step" : undefined} className="grid gap-1.5">
            <span className={`h-1 rounded-full ${done || active ? "bg-cobalt" : "bg-line"}`} aria-hidden />
            <span className={`flex items-center gap-1.5 text-xs font-bold ${active ? "text-navy" : done ? "text-cobalt" : "text-muted"}`}>
              <span
                className={`grid size-5 shrink-0 place-items-center rounded-full text-[0.65rem] ${
                  done ? "bg-cobalt text-white" : active ? "bg-navy text-white" : "bg-bg-2 text-muted"
                }`}
                aria-hidden
              >
                {done ? "✓" : i + 1}
              </span>
              <span className="truncate">
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{label}</span>
              </span>
              {done && <span className="sr-only">(completado)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Medios aceptados: se muestran antes de pedir datos (confianza, Baymard). */
function AcceptedMethods({ options }: { options: FamilyPaymentOptions }) {
  const items = [
    { key: "pse", label: "PSE", icon: null, on: true },
    { key: "breb", label: "Bre-B", icon: KeyRound, on: Boolean(options.breB) },
    { key: "nequi", label: "Nequi", icon: Smartphone, on: Boolean(options.nequi) },
    { key: "bank", label: "Transferencia", icon: Landmark, on: Boolean(options.bank) },
  ].filter((m) => m.on);
  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label="Medios de pago aceptados">
      {items.map((m) => (
        <li key={m.key} className="inline-flex min-h-8 items-center gap-1.5 rounded-control border border-line bg-white px-2.5 text-xs font-bold text-navy">
          {m.icon ? <m.icon className="size-3.5 text-cobalt" aria-hidden /> : <PseMark size="sm" />}
          {m.label}
        </li>
      ))}
    </ul>
  );
}

function TrustRow() {
  return (
    <ul className="grid gap-2 text-xs text-ink-2 sm:grid-cols-3">
      <li className="flex items-start gap-2">
        <Lock className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
        <span>
          <strong className="text-navy">Conexión cifrada.</strong> Tus datos viajan protegidos y nunca quedan en la
          dirección de la página.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
        <span>
          <strong className="text-navy">Verificación en dos pasos.</strong> Documentos + código al correo del acudiente.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <BadgeCheck className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
        <span>
          <strong className="text-navy">Pasarela certificada.</strong> PSE se procesa con Wompi (Bancolombia); el colegio
          nunca ve tus datos bancarios.
        </span>
      </li>
    </ul>
  );
}

function ChargeRow({
  charge,
  selected,
  onPay,
}: {
  charge: PublicChargeView;
  selected: boolean;
  onPay: (chargeId: string) => void;
}) {
  return (
    <li
      className={`grid gap-2 rounded-control border px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:gap-4 ${
        selected ? "border-cobalt bg-cloud/50" : "border-line"
      }`}
    >
      <div className="min-w-0">
        <p className="font-bold text-navy">{charge.concept}</p>
        <p className="text-xs text-muted">
          Vence el {formatDue(charge.dueDate)} · Ref. {charge.reference}
        </p>
      </div>
      <div className="flex items-center gap-2 sm:justify-end">
        <Chip tone={BILLING_STATUS_META[charge.status].tone}>{BILLING_STATUS_META[charge.status].label}</Chip>
        <span className="font-black text-navy tabular">{formatCop(charge.pendingCop > 0 ? charge.pendingCop : charge.netCop)}</span>
      </div>
      {charge.pendingCop > 0 ? (
        <button
          type="button"
          onClick={() => onPay(charge.id)}
          aria-pressed={selected}
          className={pillButtonClass({ variant: selected ? "outline" : "navy", size: "sm" })}
        >
          {selected ? "Seleccionada" : "Pagar"}
        </button>
      ) : (
        <span className="text-xs font-bold text-green-solid sm:text-right">Al día</span>
      )}
    </li>
  );
}

function SessionTimer({ expiresAt, onExpire }: { expiresAt: string; onExpire: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, Date.parse(expiresAt) - Date.now()));
  const expired = useRef(false);
  useEffect(() => {
    expired.current = false;
    const tick = () => {
      const ms = Math.max(0, Date.parse(expiresAt) - Date.now());
      setLeft(ms);
      if (ms === 0 && !expired.current) {
        expired.current = true;
        onExpire();
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [expiresAt, onExpire]);
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  const low = left < 3 * 60000;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-bold tabular ${low ? "text-red-solid" : "text-muted"}`}>
      <Clock3 className="size-3.5" aria-hidden />
      Sesión segura · {m}:{String(s).padStart(2, "0")}
    </span>
  );
}

/**
 * Portal público de pagos de matrícula y pensiones (sin usuario ni contraseña):
 *
 * 1. Identificación: documento del estudiante + del acudiente registrado.
 * 2. Verificación: código de 6 dígitos enviado al correo del acudiente.
 * 3. Pago: estado de cuenta a la izquierda; resumen y medios de pago a la
 *    derecha (fijo en escritorio), con el total visible antes de pagar.
 *
 * La sesión de pago dura 20 minutos y vive en una cookie httpOnly: los
 * documentos no se guardan en el navegador ni viajan en la URL.
 */
export function PublicPayPortal({ options, today }: { options: FamilyPaymentOptions; today: string }) {
  const id = useId();
  const [access, setAccess] = useState<PublicAccessState>({ status: "idle" });
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  // Documentos del paso 1 solo en memoria, para «Reenviar código»; se borran al verificar.
  const [lastDocs, setLastDocs] = useState<FormData | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  // Si la familia recarga la página con una sesión de pago vigente, continúa en el paso 3.
  useEffect(() => {
    startTransition(async () => {
      const resumed = await refreshPublicStatementAction();
      if (resumed.status === "verified") setAccess(resumed);
    });
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const statementRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (access.status === "code-sent") codeRef.current?.focus();
    if (access.status === "verified") {
      statementRef.current?.focus({ preventScroll: true });
      statementRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [access.status, access.challengeId]);

  const step: 0 | 1 | 2 = access.status === "verified" ? 2 : access.status === "code-sent" ? 1 : 0;
  const statement = access.status === "verified" ? access.statement : undefined;
  const charges: PublicChargeView[] = statement?.years.flatMap((y) => y.charges) ?? [];
  const selectedCharge = charges.find((c) => c.id === selected) ?? null;
  // Meses que se pueden sumar al pago: los siguientes del MISMO año, hasta uno con un pago en camino.
  const selectedMonths = (() => {
    if (!selectedCharge || !statement) return [];
    const year = statement.years.find((y) => y.charges.some((c) => c.id === selectedCharge.id));
    if (!year) return [];
    return payableRun(
      year.charges.map((c) => ({
        id: c.id,
        concept: c.concept,
        pendingCop: c.pendingCop,
        dueDate: formatDue(c.dueDate),
        busy: c.reports.some((r) => r.status === "PENDING"),
      })),
      selectedCharge.id,
    );
  })();

  const requestCode = (formData: FormData) => {
    setLastDocs(formData);
    startTransition(async () => {
      const next = await requestPublicPayCodeAction(access, formData);
      setAccess(next);
      if (next.status === "code-sent") setCooldown(RESEND_COOLDOWN_S);
    });
  };

  const verify = (formData: FormData) => {
    startTransition(async () => {
      const next = await verifyPublicPayCodeAction(access, formData);
      setAccess(next);
      if (next.status === "verified") setLastDocs(null);
    });
  };

  const refresh = () =>
    startTransition(async () => {
      const next = await refreshPublicStatementAction();
      setAccess(
        next.status === "verified"
          ? next
          : { status: "error", message: "Tu sesión de pago venció por seguridad. Verifica tu identidad de nuevo." },
      );
    });

  const signOut = () =>
    startTransition(async () => {
      await endPublicPaySessionAction();
      setSelected(null);
      setLastDocs(null);
      setAccess({ status: "idle" });
    });

  const onExpire = () => {
    setSelected(null);
    setAccess({ status: "error", message: "Tu sesión de pago terminó (20 minutos). Verifica tu identidad de nuevo para continuar." });
  };

  const choose = (chargeId: string) => {
    setSelected(chargeId);
    requestAnimationFrame(() => summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-5">
      <div className="grid gap-5 rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-7">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-navy text-white">
              <Building2 className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-xs font-bold tracking-wide text-cobalt uppercase">Pagos en línea</p>
              <h2 id={`${id}-title`} className="text-xl font-black text-navy sm:text-2xl">
                Pensiones y cobros del año
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-ink-2">
                {step === 2
                  ? "Identidad verificada. Elige abajo la cuota que vas a pagar."
                  : "Sin usuario ni contraseña. Paga por PSE desde tu banco o por Bre-B, Nequi o transferencia y lo reportas aquí."}
              </p>
            </div>
          </div>
          {step < 2 && <AcceptedMethods options={options} />}
        </header>

        <Stepper current={step} />

        {access.status === "error" && access.message && (
          <p role="alert" className="rounded-control border border-red-solid/30 bg-red-l/50 px-3 py-2 text-sm text-navy">
            {access.message}
          </p>
        )}

        {step === 0 && (
          <form action={requestCode} className="grid gap-4" aria-describedby={`${id}-step1-help`}>
            <p id={`${id}-step1-help`} className="text-sm text-ink-2">
              Escribe el documento del estudiante y el del acudiente <strong>responsable de pagos</strong> registrado en la
              matrícula. Te enviaremos un código a su correo.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${id}-student`} className="field-label">
                  Documento del estudiante
                </label>
                <input
                  id={`${id}-student`}
                  name="studentDoc"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={20}
                  placeholder="T.I. o registro civil"
                  className="input mt-1 min-h-12 text-base tabular"
                />
              </div>
              <div>
                <label htmlFor={`${id}-guardian`} className="field-label">
                  Documento del acudiente
                </label>
                <input
                  id={`${id}-guardian`}
                  name="guardianDoc"
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={20}
                  placeholder="Cédula del acudiente"
                  className="input mt-1 min-h-12 text-base tabular"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={pending} className={pillButtonClass({ variant: "navy" })}>
                <Mail className="size-4" aria-hidden />
                {pending ? "Verificando…" : "Enviar código de verificación"}
              </button>
              <p className="text-xs text-muted">Varios intentos con datos que no coinciden bloquean la consulta unos minutos.</p>
            </div>
          </form>
        )}

        {step === 1 && (
          <form action={verify} className="grid max-w-xl gap-4">
            <input type="hidden" name="challengeId" value={access.challengeId ?? ""} />
            <div className="flex items-start gap-3 rounded-control bg-cloud/70 px-3 py-3">
              <Mail className="mt-0.5 size-5 shrink-0 text-cobalt" aria-hidden />
              <p className="text-sm text-ink-2">
                Enviamos un código de 6 dígitos a <strong className="text-navy">{access.emailHint}</strong>. Vence en 10
                minutos. Si no lo ves, revisa la carpeta de spam.
              </p>
            </div>
            <div>
              <label htmlFor={`${id}-code`} className="field-label">
                Código de verificación
              </label>
              <input
                ref={codeRef}
                id={`${id}-code`}
                name="code"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                aria-invalid={Boolean(access.message) || undefined}
                aria-describedby={access.message ? `${id}-code-error` : undefined}
                className="input mt-1 min-h-14 max-w-56 text-center font-mono text-2xl font-black tracking-[0.4em] tabular"
              />
              {access.message && (
                <p id={`${id}-code-error`} role="alert" className="mt-1.5 text-sm font-bold text-red-solid">
                  {access.message}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" disabled={pending} className={pillButtonClass({ variant: "navy" })}>
                <ShieldCheck className="size-4" aria-hidden />
                {pending ? "Verificando…" : "Verificar y ver estado de cuenta"}
              </button>
              <button
                type="button"
                disabled={pending || cooldown > 0 || !lastDocs}
                onClick={() => lastDocs && requestCode(lastDocs)}
                className={pillButtonClass({ variant: "outline", size: "sm" })}
              >
                <RefreshCw className="size-4" aria-hidden />
                {cooldown > 0 ? `Reenviar en ${cooldown} s` : "Reenviar código"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLastDocs(null);
                  setAccess({ status: "idle" });
                }}
                className={pillButtonClass({ variant: "outline", size: "sm" })}
              >
                <ArrowLeft className="size-4" aria-hidden /> Cambiar datos
              </button>
            </div>
          </form>
        )}

        {/* Ya verificada, la familia no necesita volver a leer esto: el estado de cuenta sube. */}
        {step < 2 && <TrustRow />}
      </div>

      {step === 2 && statement && (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <div className="grid gap-4 rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-cloud text-cobalt">
                  <UserRound className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="text-xs font-bold text-muted uppercase">Estado de cuenta</p>
                  <h3 ref={statementRef} tabIndex={-1} className="scroll-mt-4 text-lg font-black text-navy outline-none">
                    {statement.studentLabel}
                  </h3>
                </div>
              </div>
              {access.expiresAt && <SessionTimer expiresAt={access.expiresAt} onExpire={onExpire} />}
            </div>

            {statement.years.length === 0 ? (
              <p className="rounded-control bg-cloud/70 px-3 py-3 text-sm text-ink-2">
                El estudiante no tiene matrícula activa con cobros. Si acabas de matricularlo, Secretaría genera las cuotas al
                formalizar la matrícula.
              </p>
            ) : (
              statement.years.map((year) => (
                <div key={year.year} className="grid gap-2">
                  <h4 className="text-sm font-extrabold text-navy">
                    Año {year.year} · {year.groupName}
                    {year.gradeName !== year.groupName ? ` (${year.gradeName})` : ""}
                  </h4>
                  {(() => {
                    const open = year.charges.filter((c) => c.pendingCop > 0);
                    const paid = year.charges.filter((c) => c.pendingCop <= 0);
                    return (
                      <>
                        {open.length > 0 ? (
                          <ul className="grid gap-2">
                            {open.map((charge) => (
                              <ChargeRow key={charge.id} charge={charge} selected={selected === charge.id} onPay={choose} />
                            ))}
                          </ul>
                        ) : (
                          <p className="rounded-control bg-green-l/50 px-3 py-2 text-sm font-bold text-navy">Este año está al día.</p>
                        )}
                        {paid.length > 0 && (
                          <details className="group rounded-control border border-line">
                            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-sm font-bold text-navy">
                              Cuotas pagadas ({paid.length})
                              <span className="text-xs text-muted group-open:hidden">Ver</span>
                              <span className="hidden text-xs text-muted group-open:inline">Ocultar</span>
                            </summary>
                            <ul className="grid gap-2 border-t border-line p-2">
                              {paid.map((charge) => (
                                <ChargeRow key={charge.id} charge={charge} selected={false} onPay={choose} />
                              ))}
                            </ul>
                          </details>
                        )}
                      </>
                    );
                  })()}
                </div>
              ))
            )}

            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <button type="button" onClick={refresh} disabled={pending} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                <RefreshCw className="size-4" aria-hidden /> Actualizar
              </button>
              <button type="button" onClick={signOut} disabled={pending} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                <LogOut className="size-4" aria-hidden /> Salir y consultar otro estudiante
              </button>
            </div>
          </div>

          <div ref={summaryRef} className="grid scroll-mt-4 gap-4 lg:sticky lg:top-4">
            <div className="grid gap-3 rounded-2xl border border-line bg-white p-5 shadow-sm">
              <p className="text-xs font-bold text-muted uppercase">Resumen</p>
              <dl className="grid gap-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-2">Saldo pendiente total</dt>
                  <dd className="font-black text-navy tabular">{formatCop(statement.totalPendingCop)}</dd>
                </div>
                {statement.overdueCount > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-2">Cuotas en mora</dt>
                    <dd className="font-bold text-red-solid tabular">{statement.overdueCount}</dd>
                  </div>
                )}
              </dl>
              {!selectedCharge && (
                <p className="rounded-control bg-cloud/70 px-3 py-2 text-sm text-ink-2">
                  {statement.totalPendingCop > 0
                    ? "Elige la cuota que quieres pagar para ver el total y los medios de pago."
                    : "¡Todo al día! No tienes cuotas pendientes."}
                </p>
              )}
            </div>

            {selectedCharge && (
              <FamilyPayPanel
                key={selectedCharge.id}
                chargeId={selectedCharge.id}
                concept={selectedCharge.concept}
                pendingCop={selectedCharge.pendingCop}
                dueDate={formatDue(selectedCharge.dueDate)}
                reference={selectedCharge.reference}
                options={options}
                reports={selectedCharge.reports}
                today={today}
                onClose={() => setSelected(null)}
                months={selectedMonths}
                checkoutAction={startPublicChargeCheckoutAction}
                reportAction={reportPublicChargePaymentAction}
                onReported={refresh}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}

"use client";

import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FileCheck2,
  FileText,
  Info,
  Printer,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  Wallet,
  X,
} from "lucide-react";
import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AdmissionApplyWizard } from "@/components/matriculas/AdmissionApplyWizard";
import { Chip } from "@/components/ui/Chip";
import { pillButtonClass } from "@/components/ui/PillButton";
import { emitToast } from "@/components/ui/ToastViewport";
import { AdmissionPayOptions } from "@/components/pagos/AdmissionPayOptions";
import { PublicPayPortal } from "@/components/pagos/PublicPayPortal";
import { PAYMENT_CHANNELS } from "@/modules/pagos/channels";
import type { FamilyPaymentOptions } from "@/modules/siga/cartera/payment-methods";
import type { Tone } from "@/modules/core/auth/roles";
import {
  createAdmissionApplicationAction,
  setAdmissionDocDeliveryAction,
  uploadAdmissionDocumentAction,
  uploadAdmissionPaymentAction,
  type AdmissionActionState,
} from "@/modules/matriculas/actions";
import {
  closeAdmissionLookupAction,
  lookupAdmissionAction,
  type AdmissionLookupState,
} from "@/modules/matriculas/lookup-actions";
import {
  ADMISSION_DOC_STATUS_META,
  ADMISSION_STATUS_META,
  formatCop,
  PAYMENT_CHANNEL_LABELS,
} from "@/modules/matriculas/catalog";
import {
  EARLY_BIRD_LABELS,
  SIBLING_LABELS,
  type EarlyBirdStatus,
  type SiblingClaimStatus,
} from "@/modules/matriculas/discount-policy";
import type {
  AdmissionApplicationDetail,
  AdmissionDocView,
  PublicGradeOption,
} from "@/modules/matriculas/queries";

const INITIAL: AdmissionActionState = { status: "idle" };
const LOOKUP_INITIAL: AdmissionLookupState = { status: "idle" };

function DocumentUploadRow({
  doc,
  trackingCode,
  guardianDocNumber,
  locked,
}: {
  doc: AdmissionDocView;
  trackingCode: string;
  guardianDocNumber: string;
  locked: boolean;
}) {
  const [state, action, pending] = useActionState(uploadAdmissionDocumentAction, INITIAL);
  const [deliveryState, deliveryAction, changingDelivery] = useActionState(setAdmissionDocDeliveryAction, INITIAL);
  const goesPhysical = !doc.hasFile && doc.status !== "APPROVED" && doc.delivery === "PHYSICAL";
  const meta = ADMISSION_DOC_STATUS_META[doc.status];
  const fileId = useId();

  useEffect(() => {
    if (state.status === "success" && state.message) {
      emitToast({ title: "Documento guardado", description: state.message, tone: "success" });
    } else if (state.status === "error" && state.message) {
      emitToast({ title: "No pudimos subir el documento", description: state.message, tone: "error" });
    }
  }, [state]);

  return (
    <li className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-bold text-navy">{doc.label}</p>
          {goesPhysical ? (
            <Chip tone="orange">Lo entregarás en físico</Chip>
          ) : (
            <Chip tone={meta.tone}>{meta.label}</Chip>
          )}
          {!doc.required && (
            <span className="rounded-pill bg-bg-2 px-2 py-0.5 text-[0.68rem] font-semibold text-muted">
              No se pide para este grado
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-muted">{doc.description}</p>
        {doc.reviewNote && (
          <p className="mt-1.5 rounded-control bg-red-l/60 px-3 py-1.5 text-xs font-semibold text-red-solid">
            Secretaría pide corregir: {doc.reviewNote}
          </p>
        )}
        {doc.hasFile && doc.originalFileName && (
          <p className="mt-1 truncate text-xs text-muted">Archivo: {doc.originalFileName}</p>
        )}
        {[state, deliveryState].map(
          (st, i) =>
            st.message && (
              <p
                key={i}
                role={st.status === "error" ? "alert" : "status"}
                className={`mt-1 text-xs font-semibold ${st.status === "error" ? "text-red-solid" : "text-green-solid"}`}
              >
                {st.message}
              </p>
            ),
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {doc.hasFile && (
          <a
            href={`/api/matriculas/documentos?tipo=doc&id=${doc.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-control border border-line-2 bg-white px-3 py-2 text-xs font-bold text-navy no-underline hover:bg-cloud"
          >
            <FileText className="size-3.5 text-cobalt" aria-hidden /> Ver archivo
          </a>
        )}
        {!locked && doc.status !== "APPROVED" && (
          <form action={action} className="flex items-center gap-2">
            <input type="hidden" name="trackingCode" value={trackingCode} />
            <input type="hidden" name="guardianDocNumber" value={guardianDocNumber} />
            <input type="hidden" name="docKey" value={doc.docKey} />
            <label
              htmlFor={fileId}
              className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-control border px-3.5 py-2 text-xs font-bold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt ${
                doc.hasFile
                  ? "border-line-2 bg-white text-navy hover:bg-cloud"
                  : "border-cobalt bg-cobalt text-white hover:bg-navy"
              }`}
            >
              <Upload className="size-3.5" aria-hidden />
              {pending ? "Subiendo…" : doc.hasFile ? "Reemplazar" : doc.status === "RESUBMIT" ? "Subir corregido" : "Subir archivo"}
              <span className="sr-only"> · {doc.label}</span>
              <input
                id={fileId}
                name="file"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                disabled={pending}
                onChange={(e) => {
                  if (e.currentTarget.files?.length) e.currentTarget.form?.requestSubmit();
                }}
                className="sr-only"
              />
            </label>
          </form>
        )}
        {!locked && !doc.essential && !doc.hasFile && doc.status !== "APPROVED" && (
          <form action={deliveryAction}>
            <input type="hidden" name="trackingCode" value={trackingCode} />
            <input type="hidden" name="guardianDocNumber" value={guardianDocNumber} />
            <input type="hidden" name="docKey" value={doc.docKey} />
            <input type="hidden" name="delivery" value={goesPhysical ? "ONLINE" : "PHYSICAL"} />
            <button
              type="submit"
              disabled={changingDelivery}
              className="inline-flex min-h-10 items-center rounded-control px-2.5 text-xs font-bold text-cobalt underline underline-offset-2 hover:text-navy focus-visible:outline-2 focus-visible:outline-cobalt"
            >
              {changingDelivery ? "Guardando…" : goesPhysical ? "Mejor lo subo aquí" : "Lo entrego en físico"}
              <span className="sr-only"> · {doc.label}</span>
            </button>
          </form>
        )}
      </div>
    </li>
  );
}

const EARLY_BIRD_TONE: Record<EarlyBirdStatus, Tone> = {
  NOT_ELIGIBLE: "sky",
  ELIGIBLE: "blue",
  CONFIRMED: "green",
  EXPIRED: "orange",
};
const SIBLING_TONE: Record<SiblingClaimStatus, Tone> = {
  NOT_REQUESTED: "sky",
  VERIFIED: "green",
  PENDING_REVIEW: "orange",
  REJECTED: "red",
};

/** Estado de los beneficios con lenguaje neutro (nunca revela datos de otros estudiantes). */
function BenefitChips({ benefits }: { benefits: { earlyBird: EarlyBirdStatus; sibling: SiblingClaimStatus } }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
      <span className="font-bold text-muted">Beneficios:</span>
      <Chip tone={EARLY_BIRD_TONE[benefits.earlyBird]}>Pronto pago · {EARLY_BIRD_LABELS[benefits.earlyBird]}</Chip>
      {benefits.sibling !== "NOT_REQUESTED" && (
        <Chip tone={SIBLING_TONE[benefits.sibling]}>Hermanos · {SIBLING_LABELS[benefits.sibling]}</Chip>
      )}
    </div>
  );
}

/** Portal interactivo de Admisiones y Matrícula en Línea 2027 (`/matriculas`). */
export function PublicAdmissionsPortal({
  grades,
  lookedUpApp,
  prefillRadicado,
  today,
  paymentOptions,
  initialMode,
}: {
  grades: PublicGradeOption[];
  /** Expediente abierto con la cookie firmada de consulta (nunca con datos de la URL). */
  lookedUpApp: AdmissionApplicationDetail | null;
  /** `?radicado=` del enlace (solo el código; el documento se escribe aquí). */
  prefillRadicado: string;
  /** Fecha de hoy en Bogotá (YYYY-MM-DD), calculada en servidor para evitar desfases. */
  today: string;
  /** Medios de pago publicados por Tesorería (llave Bre-B, Nequi, cuenta, PSE). */
  paymentOptions: FamilyPaymentOptions;
  /** `?seccion=pagos` abre el pago; `?seccion=expediente` (o `?radicado=`) la consulta. */
  initialMode?: "pay" | "track";
}) {
  const [mode, setMode] = useState<"apply" | "track" | "pay">(
    initialMode ?? (lookedUpApp ? "track" : "apply"),
  );
  const [lookupState, lookupAction, lookingUp] = useActionState(lookupAdmissionAction, LOOKUP_INITIAL);

  const [createState, createAction, creating] = useActionState(createAdmissionApplicationAction, INITIAL);
  const [payState, payAction, paying] = useActionState(uploadAdmissionPaymentAction, INITIAL);

  useEffect(() => {
    if (createState.status === "success" && createState.trackingCode) {
      emitToast({
        title: "Solicitud radicada",
        description: `Tu código es ${createState.trackingCode}.`,
        tone: "success",
      });
    } else if (createState.status === "error" && createState.message) {
      emitToast({ title: "Revisa el formulario", description: createState.message, tone: "error" });
    }
  }, [createState]);

  useEffect(() => {
    if (payState.status === "success" && payState.message) {
      emitToast({ title: "Comprobante enviado", description: payState.message, tone: "success" });
    } else if (payState.status === "error" && payState.message) {
      emitToast({ title: "No pudimos enviar el soporte", description: payState.message, tone: "error" });
    }
  }, [payState]);

  const id = useId();
  const confirmRef = useRef<HTMLHeadingElement>(null);
  /** Radicado cuya confirmación la familia ya cerró («Radicar otra solicitud»). */
  const [dismissedCode, setDismissedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const created =
    createState.status === "success" &&
    createState.trackingCode &&
    createState.guardianDocNumber &&
    dismissedCode !== createState.trackingCode &&
    lookedUpApp?.trackingCode !== createState.trackingCode
      ? { trackingCode: createState.trackingCode, guardianDocNumber: createState.guardianDocNumber }
      : null;

  // Al radicar, el foco va al título de la confirmación (lectores de pantalla y móvil).
  useEffect(() => {
    if (!created) return;
    requestAnimationFrame(() => {
      confirmRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      confirmRef.current?.focus({ preventScroll: true });
    });
  }, [created?.trackingCode]); // eslint-disable-line react-hooks/exhaustive-deps

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  // Avance del expediente consultado: solo cuentan los documentos que aplican al grado.
  const app = lookedUpApp;
  const neededDocs = app ? app.documents.filter((d) => d.required) : [];
  const otherDocs = app ? app.documents.filter((d) => !d.required) : [];
  const isReceived = (d: AdmissionDocView) => d.hasFile || d.status === "APPROVED";
  const missingDocs = neededDocs.filter((d) => !isReceived(d));
  const resubmitDocs = neededDocs.filter((d) => d.status === "RESUBMIT");
  const physicalPending = missingDocs.filter((d) => d.delivery === "PHYSICAL");
  const onlinePending = missingDocs.filter((d) => d.delivery === "ONLINE");
  const receivedCount = neededDocs.length - missingDocs.length;
  const docsDone = missingDocs.length === 0 && resubmitDocs.length === 0;
  const closed = app ? app.status === "ENROLLED" || app.status === "REJECTED" : false;

  const stages: Array<{ title: string; detail: string; state: "done" | "current" | "pending" | "review" }> = app
    ? [
        { title: "Solicitud", detail: "Radicada", state: "done" },
        {
          title: "Documentos",
          detail: `${receivedCount} de ${neededDocs.length} recibidos`,
          state: docsDone ? "done" : "current",
        },
        {
          title: "Pago",
          detail: app.paymentVerifiedAt
            ? "Verificado"
            : app.paymentReference
              ? "En verificación"
              : formatCop(app.estimatedEnrollmentCop),
          state: app.paymentVerifiedAt ? "done" : app.paymentReference ? "review" : docsDone ? "current" : "pending",
        },
        {
          title: "Cupo",
          detail: app.status === "ENROLLED" ? "¡Confirmado!" : app.status === "REJECTED" ? "No aprobado" : "Secretaría revisa",
          state: app.status === "ENROLLED" ? "done" : "pending",
        },
      ]
    : [];

  let nextStep: { tone: "green" | "red" | "blue"; title: string; body: ReactNode; href?: string; cta?: string } | null =
    null;
  if (app) {
    if (app.status === "REJECTED") {
      nextStep = {
        tone: "red",
        title: "Secretaría no aprobó esta solicitud",
        body: app.reviewNotes || "Comunícate con Secretaría si tienes preguntas.",
      };
    } else if (app.status === "ENROLLED") {
      nextStep = {
        tone: "green",
        title: "¡Matrícula confirmada! Bienvenidos a la familia Lunita",
        body: "Secretaría se comunicará contigo para el inicio de clases.",
      };
    } else if (resubmitDocs.length > 0) {
      nextStep = {
        tone: "red",
        title: `Corrige ${resubmitDocs.length === 1 ? "1 documento" : `${resubmitDocs.length} documentos`} que Secretaría devolvió`,
        body: "Mira la observación en rojo y sube el archivo corregido.",
        href: "#documentos",
        cta: "Ir a los documentos",
      };
    } else if (onlinePending.length > 0) {
      nextStep = {
        tone: "blue",
        title: `Sube ${onlinePending.length === 1 ? "el documento que falta" : `los ${onlinePending.length} documentos que faltan`}`,
        body: "Si no los tienes en digital, puedes marcarlos para entregarlos en físico en Secretaría.",
        href: "#documentos",
        cta: "Ir a los documentos",
      };
    } else if (!app.paymentReference && !app.paymentVerifiedAt) {
      nextStep = {
        tone: "blue",
        title: `Paga la matrícula (${formatCop(app.estimatedEnrollmentCop)}) y reporta el comprobante`,
        body: "Con PSE se confirma solo; si pagas por Nequi, Bre-B o transferencia, reporta la referencia.",
        href: "#pago",
        cta: "Ir al pago",
      };
    } else {
      nextStep = {
        tone: "green",
        title: "Ya hiciste todo lo que te correspondía",
        body: "Secretaría está revisando tu solicitud. Vuelve aquí con tu código para ver el avance.",
      };
    }
  }

  const modes = [
    {
      key: "apply" as const,
      icon: Sparkles,
      title: "Solicitar cupo",
      hint: "Familias nuevas o renovación. Llenas el formulario y recibes un código.",
    },
    {
      key: "track" as const,
      icon: FileCheck2,
      title: "Continuar mi proceso",
      hint: "Ya tengo código de radicado: documentos, pago y estado.",
    },
    {
      key: "pay" as const,
      icon: Wallet,
      title: "Pagar pensiones",
      hint: "Estudiantes que ya están matriculados.",
    },
  ];

  return (
    <div className="grid gap-6">
      {/* Selector de lo que la familia viene a hacer */}
      <nav id="tareas" aria-labelledby={`${id}-modes`} className="scroll-mt-4 rounded-2xl border border-line bg-white p-3 shadow-md sm:p-4">
        <h2 id={`${id}-modes`} className="px-1 pb-3 text-sm font-extrabold text-navy">
          ¿Qué necesitas hacer hoy?
        </h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {modes.map(({ key, icon: Icon, title, hint }) => {
            const active = mode === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                aria-pressed={active}
                className={`flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt ${
                  active ? "border-cobalt bg-cobalt text-white" : "border-line bg-white text-navy hover:border-cobalt/40 hover:bg-cloud"
                }`}
              >
                <span
                  className={`grid size-9 shrink-0 place-items-center rounded-lg ${active ? "bg-white/15" : "bg-cloud text-cobalt"}`}
                >
                  <Icon className="size-4.5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-extrabold">{title}</span>
                  <span className={`mt-0.5 block text-xs leading-snug ${active ? "text-white/85" : "text-muted"}`}>
                    {hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Confirmación tras radicar: reemplaza al formulario hasta que la familia decida qué sigue */}
      {created && (
        <section
          aria-labelledby={`${id}-ok`}
          className="grid gap-5 rounded-2xl border border-green-solid/35 bg-white p-5 shadow-sm sm:p-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-green-solid uppercase">
                <CheckCircle2 className="size-4" aria-hidden /> Etapa 1 completa · Solicitud radicada
              </p>
              <h2 id={`${id}-ok`} ref={confirmRef} tabIndex={-1} className="mt-1 text-2xl font-black text-navy outline-none">
                ¡Listo! Recibimos tu solicitud
              </h2>
              <p className="mt-1 max-w-xl text-sm text-ink-2">
                Guarda tu código de radicado. Con él y tu número de documento entras a «Continuar mi proceso» cuando
                quieras.
              </p>
              {createState.benefits && <BenefitChips benefits={createState.benefits} />}
            </div>
            <div className="grid gap-2 rounded-xl border-2 border-dashed border-cobalt/40 bg-cloud/60 px-4 py-3">
              <p className="text-[0.68rem] font-bold tracking-wide text-muted uppercase">Tu código de radicado</p>
              <p className="font-mono text-2xl font-black tracking-wider text-cobalt">{created.trackingCode}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => copyCode(created.trackingCode)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-line-2 bg-white px-3 text-xs font-bold text-navy hover:bg-cloud focus-visible:outline-2 focus-visible:outline-cobalt"
                >
                  <Copy className="size-3.5" aria-hidden /> {copied ? "¡Copiado!" : "Copiar"}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-line-2 bg-white px-3 text-xs font-bold text-navy hover:bg-cloud focus-visible:outline-2 focus-visible:outline-cobalt"
                >
                  <Printer className="size-3.5" aria-hidden /> Imprimir
                </button>
              </div>
              <p className="sr-only" aria-live="polite">
                {copied ? "Código copiado" : ""}
              </p>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-extrabold text-navy">¿Qué sigue?</h3>
            <ol className="mt-2 grid gap-2 sm:grid-cols-3">
              {[
                ["2", "Documentos", "Sube los que faltan o llévalos en físico a Secretaría. No hay prisa: no bloquean tu cupo."],
                ["3", "Pago", "Paga la matrícula por PSE, Nequi, Bre-B o transferencia y reporta el comprobante."],
                ["4", "Cupo confirmado", "Secretaría revisa todo y confirma tu cupo. Ves el avance aquí con tu código."],
              ].map(([n, title, text]) => (
                <li key={n} className="flex gap-3 rounded-xl border border-line bg-bg-2/50 p-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-cobalt text-xs font-black text-yellow">
                    {n}
                  </span>
                  <span>
                    <span className="block text-sm font-extrabold text-navy">{title}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted">{text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => setDismissedCode(created.trackingCode)}
              className="text-sm font-bold text-cobalt underline underline-offset-2 hover:text-navy"
            >
              Radicar otra solicitud (otro hijo o hija)
            </button>
            {/* Abre el expediente por POST: el documento va en el cuerpo, nunca en la URL. */}
            <form action={lookupAction} onSubmit={() => setMode("track")}>
              <input type="hidden" name="radicado" value={created.trackingCode} />
              <input type="hidden" name="guardianDoc" value={created.guardianDocNumber} />
              <button type="submit" disabled={lookingUp} className={pillButtonClass({ variant: "navy" })}>
                {lookingUp ? "Abriendo…" : "Continuar con documentos y pago"} <ArrowRight aria-hidden />
              </button>
            </form>
          </div>
        </section>
      )}

      {mode === "pay" && (
        <div className="grid gap-3">
          <p className="flex items-start gap-2 rounded-xl border border-cobalt/25 bg-cloud/60 px-4 py-3 text-sm text-ink-2">
            <Info className="mt-0.5 size-4 shrink-0 text-cobalt" aria-hidden />
            <span>
              Esta opción es para <strong className="text-navy">estudiantes que ya están matriculados</strong>. Si estás
              en proceso de admisión, paga la matrícula desde{" "}
              <button
                type="button"
                onClick={() => setMode("track")}
                className="font-bold text-cobalt underline underline-offset-2 hover:text-navy"
              >
                Continuar mi proceso
              </button>
              .
            </span>
          </p>
          <PublicPayPortal options={paymentOptions} today={today} />
        </div>
      )}

      {/* El formulario sigue montado al cambiar de opción: la familia no pierde lo que escribió. */}
      <div hidden={mode !== "apply" || Boolean(created)}>
        <AdmissionApplyWizard
          key={dismissedCode ?? "borrador"}
          grades={grades}
          today={today}
          createAction={createAction}
          createState={createState}
          creating={creating}
        />
      </div>

      {/* =================================================================
          CONTINUAR MI PROCESO: CONSULTA DE RADICADO, DOCUMENTOS Y PAGO
         ================================================================= */}
      {mode === "track" && (
        <div className="grid gap-6">
          {!app && (
            <form
              action={lookupAction}
              className="grid gap-4 rounded-2xl border border-line bg-white p-5 shadow-xs sm:grid-cols-[1fr_1fr_auto] sm:items-start sm:p-6"
            >
              <div className="sm:col-span-3">
                <h2 className="text-lg font-extrabold text-navy">Abre tu expediente</h2>
                <p className="mt-0.5 text-sm text-ink-2">
                  Aquí subes los documentos que faltan, pagas la matrícula y ves en qué va tu solicitud.
                </p>
              </div>
              <div>
                <label htmlFor={`${id}-q-code`} className="field-label">Código de radicado</label>
                <input
                  id={`${id}-q-code`}
                  name="radicado"
                  required
                  maxLength={40}
                  autoComplete="off"
                  aria-describedby={`${id}-q-code-hint`}
                  defaultValue={lookupState.radicado ?? (prefillRadicado || "")}
                  placeholder="ADM-2027-XXXXXX"
                  className="input mt-1 min-h-11 font-mono text-sm uppercase"
                />
                <p id={`${id}-q-code-hint`} className="mt-1 text-xs text-muted">
                  Lo recibiste al radicar la solicitud. Empieza por ADM-2027.
                </p>
              </div>
              <div>
                <label htmlFor={`${id}-q-doc`} className="field-label">Documento del acudiente</label>
                <input
                  id={`${id}-q-doc`}
                  name="guardianDoc"
                  required
                  minLength={5}
                  maxLength={20}
                  inputMode="numeric"
                  autoComplete="off"
                  aria-describedby={`${id}-q-doc-hint`}
                  placeholder="Solo números"
                  className="input mt-1 min-h-11 text-sm tabular"
                />
                <p id={`${id}-q-doc-hint`} className="mt-1 text-xs text-muted">
                  El que escribiste como acudiente en la solicitud.
                </p>
              </div>
              <button type="submit" disabled={lookingUp} className={`${pillButtonClass({ variant: "navy" })} sm:mt-6`}>
                <Search aria-hidden /> {lookingUp ? "Abriendo…" : "Abrir expediente"}
              </button>
              <p className="text-xs text-muted sm:col-span-3">
                <ShieldCheck className="mr-1 inline size-3.5 align-[-2px] text-cobalt" aria-hidden />
                Por tu seguridad el expediente queda abierto 30 minutos en este navegador. En un equipo compartido,
                ciérralo al terminar. ¿Perdiste el código? Comunícate con Secretaría.
              </p>
            </form>
          )}

          {lookupState.status === "error" && lookupState.message && !app && (
            <div
              role="alert"
              className="rounded-2xl border border-orange-solid/40 bg-orange-l/50 p-5 text-sm font-semibold text-navy"
            >
              {lookupState.message}
            </div>
          )}

          {app && nextStep && (
            <div className="grid gap-6">
              {/* Resumen y avance del expediente */}
              <section aria-labelledby={`${id}-exp`} className="grid gap-5 rounded-2xl border border-line bg-white p-5 shadow-xs sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-extrabold text-cobalt">Radicado {app.trackingCode}</p>
                    <h2 id={`${id}-exp`} className="mt-0.5 text-xl font-black text-navy">
                      {app.studentFirstName} {app.studentLastName} · {app.targetGradeName}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted">
                      Acudiente: {app.guardianFirstName} {app.guardianLastName}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tone={ADMISSION_STATUS_META[app.status].tone}>{ADMISSION_STATUS_META[app.status].label}</Chip>
                    <form action={closeAdmissionLookupAction}>
                      <button
                        type="submit"
                        className="inline-flex min-h-9 items-center gap-1 rounded-control border border-line-2 bg-white px-3 text-xs font-bold text-navy hover:bg-cloud focus-visible:outline-2 focus-visible:outline-cobalt"
                      >
                        <X className="size-3.5" aria-hidden /> Cerrar expediente
                      </button>
                    </form>
                  </div>
                </div>

                <ol aria-label="Avance de tu matrícula" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {stages.map((s, i) => (
                    <li
                      key={s.title}
                      aria-current={s.state === "current" ? "step" : undefined}
                      className={`flex items-center gap-2.5 rounded-xl border p-3 ${
                        s.state === "done"
                          ? "border-green-solid/35 bg-green-l/45"
                          : s.state === "current"
                            ? "border-cobalt bg-cloud/70"
                            : s.state === "review"
                              ? "border-orange-solid/40 bg-orange-l/40"
                              : "border-line bg-bg-2/40"
                      }`}
                    >
                      <span
                        className={`grid size-7 shrink-0 place-items-center rounded-lg text-xs font-black ${
                          s.state === "done"
                            ? "bg-green-solid text-white"
                            : s.state === "current"
                              ? "bg-cobalt text-yellow"
                              : "bg-white text-muted"
                        }`}
                      >
                        {s.state === "done" ? <Check className="size-3.5" aria-hidden /> : i + 1}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-extrabold text-navy">{s.title}</span>
                        <span className="block text-[0.72rem] leading-tight text-ink-2">{s.detail}</span>
                        <span className="sr-only">
                          {s.state === "done" ? " (completo)" : s.state === "current" ? " (paso actual)" : ""}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>

                <div
                  role="status"
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-l-4 px-4 py-3 ${
                    nextStep.tone === "green"
                      ? "border-green-solid bg-green-l/45"
                      : nextStep.tone === "red"
                        ? "border-red-solid bg-red-l/45"
                        : "border-cobalt bg-cloud/70"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-[0.68rem] font-extrabold tracking-wide text-muted uppercase">Tu próximo paso</p>
                    <p className="text-sm font-extrabold text-navy">{nextStep.title}</p>
                    <p className="mt-0.5 text-xs text-ink-2">{nextStep.body}</p>
                    {physicalPending.length > 0 && !closed && (
                      <p className="mt-1.5 text-xs text-ink-2">
                        <strong className="text-navy">Para llevar en físico a Secretaría:</strong>{" "}
                        {physicalPending.map((d) => d.label).join(", ")}.
                      </p>
                    )}
                  </div>
                  {nextStep.href && (
                    <a href={nextStep.href} className={pillButtonClass({ variant: "navy", size: "sm" })}>
                      {nextStep.cta} <ArrowRight aria-hidden />
                    </a>
                  )}
                </div>

                <BenefitChips benefits={{ earlyBird: app.earlyBirdStatus, sibling: app.siblingClaimStatus }} />

                {app.reviewNotes && app.status !== "REJECTED" && (
                  <p className="rounded-xl bg-cloud px-4 py-3 text-xs font-semibold text-navy">
                    Nota de Secretaría: {app.reviewNotes}
                  </p>
                )}
              </section>

              {/* Etapa 2 · Documentos */}
              <section
                id="documentos"
                aria-labelledby={`${id}-docs`}
                className="scroll-mt-6 overflow-hidden rounded-2xl border border-line bg-white shadow-xs"
              >
                <div className="grid gap-1 border-b border-line bg-[#F8FAFF] px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id={`${id}-docs`} className="flex items-center gap-2 text-base font-extrabold text-navy">
                      <ShieldCheck className="size-4 text-cobalt" aria-hidden /> Etapa 2 · Documentos
                    </h3>
                    <span className="text-xs font-bold text-navy tabular">
                      {receivedCount} de {neededDocs.length} recibidos
                    </span>
                  </div>
                  <p className="text-xs text-muted">
                    PDF o foto (JPG, PNG, WebP), máximo 5 MB. Si no lo tienes en digital, márcalo «en físico» y llévalo
                    a Secretaría.
                  </p>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                    <div
                      className="h-full rounded-full bg-cobalt transition-[width]"
                      style={{ width: `${neededDocs.length ? Math.round((receivedCount / neededDocs.length) * 100) : 0}%` }}
                    />
                  </div>
                </div>
                <ul className="divide-y divide-line">
                  {neededDocs.map((doc) => (
                    <DocumentUploadRow
                      key={doc.docKey}
                      doc={doc}
                      trackingCode={app.trackingCode}
                      guardianDocNumber={app.guardianDocNumber}
                      locked={closed}
                    />
                  ))}
                </ul>
                {otherDocs.length > 0 && (
                  <details className="border-t border-line px-5 py-3 text-sm">
                    <summary className="cursor-pointer text-xs font-bold text-cobalt">
                      Otros documentos (no se piden para {app.targetGradeName})
                    </summary>
                    <ul className="mt-2 divide-y divide-line">
                      {otherDocs.map((doc) => (
                        <DocumentUploadRow
                          key={doc.docKey}
                          doc={doc}
                          trackingCode={app.trackingCode}
                          guardianDocNumber={app.guardianDocNumber}
                          locked={closed}
                        />
                      ))}
                    </ul>
                  </details>
                )}
              </section>

              {/* Etapa 3 · Pago */}
              {app.status !== "REJECTED" && (
                <section id="pago" aria-labelledby={`${id}-pay`} className="grid scroll-mt-6 gap-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                    <h3 id={`${id}-pay`} className="flex items-center gap-2 text-base font-extrabold text-navy">
                      <CreditCard className="size-4 text-cobalt" aria-hidden /> Etapa 3 · Pago de la matrícula
                    </h3>
                    <span className="text-sm font-black text-cobalt tabular">{formatCop(app.estimatedEnrollmentCop)}</span>
                  </div>

                  {app.paymentVerifiedAt ? (
                    <p className="flex items-center gap-2 rounded-2xl border border-green-solid/35 bg-green-l/45 px-5 py-4 text-sm font-semibold text-navy">
                      <CheckCircle2 className="size-4 text-green-solid" aria-hidden /> Secretaría verificó tu pago
                      {app.paymentReference ? ` (ref. ${app.paymentReference})` : ""}.
                    </p>
                  ) : (
                    <>
                      {app.paymentReference && (
                        <p className="rounded-2xl border border-orange-solid/35 bg-orange-l/40 px-5 py-4 text-sm text-navy">
                          <strong>Reportaste tu pago</strong>
                          {app.paymentChannel ? ` por ${PAYMENT_CHANNEL_LABELS[app.paymentChannel]}` : ""} (ref.{" "}
                          {app.paymentReference}). Secretaría lo está verificando; si te equivocaste, puedes reportarlo de
                          nuevo abajo.
                        </p>
                      )}

                      {/* Observación de Secretaría sobre un soporte rechazado */}
                      {!app.paymentReference && app.paymentRejectedAt && app.paymentReviewNote && (
                        <p role="status" className="rounded-2xl border border-red-solid/30 bg-red-l/60 px-5 py-4 text-sm text-navy">
                          <strong className="text-red-solid">Tu soporte de pago no se pudo verificar.</strong>{" "}
                          {app.paymentReviewNote} Vuelve a reportarlo abajo.
                        </p>
                      )}

                      <AdmissionPayOptions
                        trackingCode={app.trackingCode}
                        guardianDocNumber={app.guardianDocNumber}
                        amountCop={app.estimatedEnrollmentCop}
                        options={paymentOptions}
                      />

                      <form action={payAction} className="grid gap-4 rounded-2xl border border-line bg-white p-5 shadow-xs sm:p-6">
                        <div className="border-b border-line pb-3">
                          <h4 className="text-base font-extrabold text-navy">¿Pagaste por Nequi, Bre-B o transferencia?</h4>
                          <p className="mt-0.5 text-xs text-muted">
                            Reporta aquí la referencia para que Secretaría lo verifique. Los pagos por PSE no se reportan.
                          </p>
                        </div>

                        <input type="hidden" name="trackingCode" value={app.trackingCode} />
                        <input type="hidden" name="guardianDocNumber" value={app.guardianDocNumber} />

                        <div className="grid gap-4 sm:grid-cols-3">
                          <div>
                            <label htmlFor={`${id}-ch`} className="field-label">Medio de pago</label>
                            <select
                              id={`${id}-ch`}
                              name="paymentChannel"
                              defaultValue={app.paymentChannel ?? "NEQUI"}
                              className="input mt-1 min-h-11 text-sm"
                            >
                              {PAYMENT_CHANNELS.filter((c) => c !== "PSE" && c !== "CARD").map((c) => (
                                <option key={c} value={c}>{PAYMENT_CHANNEL_LABELS[c]}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor={`${id}-ref`} className="field-label">Número de referencia</label>
                            <input
                              id={`${id}-ref`}
                              name="paymentReference"
                              required
                              aria-describedby={`${id}-ref-hint`}
                              defaultValue={app.paymentReference ?? ""}
                              placeholder="Ej. NQ-849201"
                              className="input mt-1 min-h-11 text-sm"
                            />
                            <p id={`${id}-ref-hint`} className="mt-1 text-xs text-muted">
                              Aparece en el comprobante de tu banco o app.
                            </p>
                          </div>
                          <div>
                            <label htmlFor={`${id}-rec`} className="field-label">
                              Comprobante <span className="font-semibold text-muted normal-case">(opcional)</span>
                            </label>
                            <input
                              id={`${id}-rec`}
                              name="receipt"
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp"
                              className="mt-2 block w-full min-w-0 text-sm text-ink-2 file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-control file:border file:border-line-2 file:bg-cloud file:px-4 file:py-2 file:text-sm file:font-bold file:text-cobalt"
                            />
                          </div>
                        </div>

                        {payState.message && (
                          <p
                            role={payState.status === "error" ? "alert" : "status"}
                            className={`text-sm font-semibold ${
                              payState.status === "error" ? "text-red-solid" : "text-green-solid"
                            }`}
                          >
                            {payState.message}
                          </p>
                        )}

                        <div className="flex justify-end">
                          <button type="submit" disabled={paying} className={pillButtonClass({ variant: "navy", size: "sm" })}>
                            {paying ? "Enviando…" : "Enviar comprobante a Secretaría"}
                          </button>
                        </div>
                      </form>
                    </>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

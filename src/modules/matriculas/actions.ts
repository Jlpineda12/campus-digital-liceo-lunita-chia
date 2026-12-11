"use server";

import { and, count, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import {
  academicYears,
  admissionApplications,
  courseAssignments,
  enrollmentDocuments,
  enrollments,
  grades,
  groups,
  guardianLinks,
  levels,
  users,
} from "@/db/schema";
import { DOCUMENT_TYPES } from "@/modules/core/academic-structure/constants";
import { PAYMENT_CHANNELS } from "@/db/schema/matriculas";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { PAYMENT_POLICY } from "@/modules/core/security/throttle";
import { requirePermission, requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta, getSession } from "@/modules/core/auth/session";
import {
  allocateUsername,
  queueAccountForApproval,
  unusablePasswordHash,
} from "@/modules/core/credentials/service";
import { generateInstitutionalEmail } from "@/modules/core/users/bulk";
import { normalizeDocumentNumber } from "@/modules/core/users/schemas";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { createAdmissionCharges, recordVerifiedEnrollmentPayment } from "./billing-link";
import { hasPendingOnlinePayment } from "@/modules/siga/cartera/online-payments";
import {
  earlyBirdAtSubmission,
  earlyBirdOnPayment,
  effectiveDiscounts,
  type EarlyBirdStatus,
  type SiblingClaimStatus,
} from "./discount-policy";
import { findLinkedActiveSibling, verifySiblingClaim, type SiblingCheck } from "./siblings";
import {
  guardPublicLookup,
  guardPublicUpload,
  PUBLIC_LOOKUP_BLOCKED_MESSAGE,
  PUBLIC_UPLOAD_BLOCKED_MESSAGE,
  publicLookupKeyForDocument,
  recordFailedPublicLookup,
  recordPublicUpload,
} from "./public-guard";
import { sanitizeAulaText } from "@/modules/aula/sanitize";
import {
  ADMISSION_DOC_KEYS,
  ADMISSION_DOCUMENTS,
  calculateAdmissionFees,
  ENROLLMENT_TYPES,
  ESSENTIAL_ADMISSION_DOC_KEYS,
  generateTrackingCode,
} from "./catalog";
import type { AdmissionDocDelivery } from "@/db/schema/matriculas";
import { readSimatFields } from "./simat-schema";
import { deletePrivateAdmissionFile, savePrivateAdmissionFile } from "./storage";

export interface AdmissionActionState {
  status: "idle" | "success" | "error";
  message?: string;
  /** Campo del formulario que originó el error (para señalarlo junto al campo). */
  field?: string;
  trackingCode?: string;
  guardianDocNumber?: string;
  /** Resultado de la verificación de descuentos al radicar. */
  benefits?: { earlyBird: EarlyBirdStatus; sibling: SiblingClaimStatus };
  issuedCredentials?: Array<{
    role: string;
    fullName: string;
    email: string;
    documentNumber: string;
    /** Usuario de acceso (`nombre.apellido`). */
    username?: string;
    /** `null`: sin contraseña aún (por aprobar) o la cuenta ya existía y conserva la suya. */
    password: string | null;
    /** Cuenta creada automáticamente que espera la aprobación de Secretaría en Credenciales. */
    awaitingApproval?: boolean;
  }>;
  /** Estudiante creado o vinculado al formalizar (para abrir su ficha de credenciales). */
  studentUserId?: string;
}

const createAdmissionSchema = z.object({
  applicationType: z.enum(ENROLLMENT_TYPES),
  targetGradeId: z.uuid({ error: "Selecciona el grado al que aspiras." }),
  studentFirstName: z
    .string({ error: "Ingresa los nombres del estudiante." })
    .trim()
    .min(2, "Escribe los nombres del estudiante (mínimo 2 letras).")
    .max(80, "Los nombres del estudiante son demasiado largos (máximo 80 caracteres)."),
  studentLastName: z
    .string({ error: "Ingresa los apellidos del estudiante." })
    .trim()
    .min(2, "Escribe los apellidos del estudiante (mínimo 2 letras).")
    .max(80, "Los apellidos del estudiante son demasiado largos (máximo 80 caracteres)."),
  studentDocType: z.enum(DOCUMENT_TYPES),
  studentDocNumber: z
    .string()
    .trim()
    .min(5, "El documento del estudiante debe tener al menos 5 dígitos.")
    .max(25, "El documento del estudiante es demasiado largo."),
  studentBirthDate: z.string().trim().optional().default(""),
  studentEps: z.string().trim().max(80, "El nombre de la EPS es demasiado largo.").optional().default(""),
  studentBloodType: z.string().trim().max(10, "Escribe el grupo sanguíneo así: O+, A−, AB+…").optional().default(""),
  previousSchool: z.string().trim().max(120, "El nombre del colegio anterior es demasiado largo.").optional().default(""),
  guardianFirstName: z
    .string({ error: "Ingresa los nombres del acudiente." })
    .trim()
    .min(2, "Escribe los nombres del acudiente (mínimo 2 letras).")
    .max(80, "Los nombres del acudiente son demasiado largos (máximo 80 caracteres)."),
  guardianLastName: z
    .string({ error: "Ingresa los apellidos del acudiente." })
    .trim()
    .min(2, "Escribe los apellidos del acudiente (mínimo 2 letras).")
    .max(80, "Los apellidos del acudiente son demasiado largos (máximo 80 caracteres)."),
  guardianDocType: z.enum(DOCUMENT_TYPES),
  guardianDocNumber: z
    .string()
    .trim()
    .min(5, "El documento del acudiente debe tener al menos 5 dígitos.")
    .max(25, "El documento del acudiente es demasiado largo."),
  guardianEmail: z
    .email({ error: "Escribe un correo válido, por ejemplo nombre@correo.com." })
    .trim()
    .toLowerCase(),
  guardianPhone: z
    .string()
    .trim()
    .min(7, "Escribe un celular de contacto válido (mínimo 7 dígitos).")
    .max(25, "El celular de contacto es demasiado largo."),
  address: z.string().trim().max(180, "La dirección es demasiado larga (máximo 180 caracteres).").optional().default(""),
  /** La familia declara tener hijos en el colegio; el servidor lo verifica. */
  claimsSibling: z.boolean().default(false),
  siblingDocNumber: z.string().trim().max(25).optional().default(""),
  habeasDataAccepted: z.literal(true, {
    error: "Debes aceptar la Política de Tratamiento de Datos de Menores (Ley 1581).",
  }),
});

/** Radica una nueva solicitud de matrícula o renovación 2027 (ruta pública o familia autenticada). */
export async function createAdmissionApplicationAction(
  _prev: AdmissionActionState,
  formData: FormData,
): Promise<AdmissionActionState> {
  const parsed = createAdmissionSchema.safeParse({
    applicationType: formText(formData, "applicationType") || "NEW",
    targetGradeId: formText(formData, "targetGradeId"),
    studentFirstName: formText(formData, "studentFirstName"),
    studentLastName: formText(formData, "studentLastName"),
    studentDocType: formText(formData, "studentDocType") || "TI",
    studentDocNumber: normalizeDocumentNumber(formText(formData, "studentDocNumber") ?? ""),
    studentBirthDate: formText(formData, "studentBirthDate") ?? "",
    studentEps: formText(formData, "studentEps") ?? "",
    studentBloodType: formText(formData, "studentBloodType") ?? "",
    previousSchool: formText(formData, "previousSchool") ?? "",
    guardianFirstName: formText(formData, "guardianFirstName"),
    guardianLastName: formText(formData, "guardianLastName"),
    guardianDocType: formText(formData, "guardianDocType") || "CC",
    guardianDocNumber: normalizeDocumentNumber(formText(formData, "guardianDocNumber") ?? ""),
    guardianEmail: formText(formData, "guardianEmail"),
    guardianPhone: formText(formData, "guardianPhone"),
    address: formText(formData, "address") ?? "",
    claimsSibling: formData.get("claimsSibling") === "on",
    siblingDocNumber: normalizeDocumentNumber(formText(formData, "siblingDocNumber") ?? ""),
    habeasDataAccepted: formData.get("habeasDataAccepted") === "on",
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      status: "error",
      message: issue?.message ?? "Revisa los datos del formulario.",
      field: typeof issue?.path[0] === "string" ? issue.path[0] : undefined,
    };
  }
  const input = parsed.data;
  // Variables de caracterización SIMAT (opcionales al radicar; Secretaría completa lo que falte).
  const simat = readSimatFields(formData);
  if (!simat.success) {
    const issue = simat.error.issues[0];
    return {
      status: "error",
      message: issue?.message ?? "Revisa los datos para el SIMAT.",
      field: typeof issue?.path[0] === "string" ? issue.path[0] : undefined,
    };
  }

  const [gradeRow] = await db
    .select({ id: grades.id, levelCode: levels.code })
    .from(grades)
    .innerJoin(levels, eq(levels.id, grades.levelId))
    .where(eq(grades.id, input.targetGradeId))
    .limit(1);
  if (!gradeRow) {
    return { status: "error", message: "El grado seleccionado no es válido.", field: "targetGradeId" };
  }

  const session = await getSession();

  // Descuentos verificados en servidor (nunca autodeclarados).
  const earlyBird = earlyBirdAtSubmission(todayInBogota());
  let siblingCheck: SiblingCheck | null = null;
  if (session?.user.role === "GUARDIAN") {
    const [current] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.documentNumber, input.studentDocNumber))
      .limit(1);
    siblingCheck = await findLinkedActiveSibling(session.user.id, current?.id ?? null);
  }
  if (!siblingCheck && input.claimsSibling) {
    if (input.siblingDocNumber.length < 5) {
      return {
        status: "error",
        message: "Escribe el número de documento del hermano(a) que estudia en el Liceo.",
        field: "siblingDocNumber",
      };
    }
    siblingCheck = await verifySiblingClaim({
      guardianDocNumber: input.guardianDocNumber,
      siblingDocNumber: input.siblingDocNumber,
      studentDocNumber: input.studentDocNumber,
      targetYear: 2027,
    });
  }
  const siblingStatus: SiblingClaimStatus = siblingCheck?.status ?? "NOT_REQUESTED";
  const discounts = effectiveDiscounts({ earlyBird, sibling: siblingStatus });
  const fees = calculateAdmissionFees({ levelCode: gradeRow.levelCode, ...discounts });

  // Documentos esenciales (identidad del estudiante y del acudiente): se adjuntan al radicar.
  // Los demás no bloquean: la familia elige «lo subo después» o «lo entrego en físico».
  const docLabel = (docKey: string) => ADMISSION_DOCUMENTS.find((d) => d.key === docKey)?.label ?? "el documento";
  const essentialFiles: Array<{ docKey: string; file: File }> = [];
  for (const docKey of ESSENTIAL_ADMISSION_DOC_KEYS) {
    const raw = formData.get(`doc_${docKey}`);
    if (!(raw instanceof File) || raw.size === 0) {
      return {
        status: "error",
        message: `Adjunta «${docLabel(docKey)}» (PDF o foto, máximo 5 MB).`,
        field: `doc_${docKey}`,
      };
    }
    essentialFiles.push({ docKey, file: raw });
  }
  const deliveryFor = (docKey: string): AdmissionDocDelivery =>
    formData.get(`delivery_${docKey}`) === "PHYSICAL" ? "PHYSICAL" : "ONLINE";

  const { ip } = await getRequestMeta();
  if (!(await guardPublicUpload(publicLookupKeyForDocument(input.guardianDocNumber), ip))) {
    return { status: "error", message: PUBLIC_UPLOAD_BLOCKED_MESSAGE };
  }
  const storedEssentials = new Map<string, { storageKey: string; sizeBytes: number; originalName: string }>();
  for (const { docKey, file } of essentialFiles) {
    const stored = await savePrivateAdmissionFile(file);
    if (!stored.ok) {
      await Promise.all([...storedEssentials.values()].map((s) => deletePrivateAdmissionFile(s.storageKey)));
      return { status: "error", message: `«${docLabel(docKey)}»: ${stored.message}`, field: `doc_${docKey}` };
    }
    storedEssentials.set(docKey, stored);
  }

  const trackingCode = generateTrackingCode(2027);
  const birthDate = /^\d{4}-\d{2}-\d{2}$/.test(input.studentBirthDate) ? input.studentBirthDate : null;

  const submittedAt = new Date();
  let createdId: string;
  try {
    createdId = await db.transaction(async (tx) => {
      const [existingStudent] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.documentNumber, input.studentDocNumber))
        .limit(1);

      const [created] = await tx
        .insert(admissionApplications)
        .values({
          trackingCode,
          targetYear: 2027,
          applicationType: input.applicationType,
          status: "SUBMITTED",
          targetGradeId: gradeRow.id,
          existingStudentId: existingStudent?.id ?? null,
          existingGuardianId: session?.user.role === "GUARDIAN" ? session.user.id : null,
          studentFirstName: sanitizeAulaText(input.studentFirstName),
          studentLastName: sanitizeAulaText(input.studentLastName),
          studentDocType: input.studentDocType,
          studentDocNumber: input.studentDocNumber,
          studentBirthDate: birthDate,
          studentEps: sanitizeAulaText(input.studentEps),
          studentBloodType: sanitizeAulaText(input.studentBloodType).toUpperCase().slice(0, 6),
          previousSchool: sanitizeAulaText(input.previousSchool),
          ...simat.data,
          guardianFirstName: sanitizeAulaText(input.guardianFirstName),
          guardianLastName: sanitizeAulaText(input.guardianLastName),
          guardianDocType: input.guardianDocType,
          guardianDocNumber: input.guardianDocNumber,
          guardianEmail: input.guardianEmail,
          guardianPhone: sanitizeAulaText(input.guardianPhone),
          address: sanitizeAulaText(input.address),
          earlyBirdStatus: earlyBird,
          siblingClaimStatus: siblingStatus,
          siblingReferenceDoc: input.claimsSibling ? input.siblingDocNumber || null : null,
          siblingVerificationNote: siblingCheck?.note ?? null,
          hasSiblingDiscount: discounts.hasSiblingDiscount,
          hasEarlyBirdDiscount: discounts.hasEarlyBirdDiscount,
          estimatedEnrollmentCop: fees.enrollmentFinal,
          estimatedMonthlyCop: fees.monthlyFinal,
          habeasDataAcceptedAt: new Date(),
          habeasDataIp: ip,
          habeasDataVersion: "2026-v1",
        })
        .returning({ id: admissionApplications.id });

      await tx.insert(enrollmentDocuments).values(
        ADMISSION_DOC_KEYS.map((docKey) => {
          const stored = storedEssentials.get(docKey);
          return stored
            ? {
                applicationId: created!.id,
                docKey,
                status: "UPLOADED" as const,
                delivery: "ONLINE" as const,
                storageKey: stored.storageKey,
                originalFileName: stored.originalName,
                fileSizeBytes: stored.sizeBytes,
                uploadedAt: submittedAt,
              }
            : { applicationId: created!.id, docKey, status: "PENDING" as const, delivery: deliveryFor(docKey) };
        }),
      );

      await recordAudit(
        {
          actorUserId: session?.user.id ?? null,
          action: "ADMISSION_SUBMITTED",
          entityType: "admission_application",
          entityId: created!.id,
          after: {
            trackingCode,
            applicationType: input.applicationType,
            targetGradeId: gradeRow.id,
            physicalDocs: ADMISSION_DOC_KEYS.filter((k) => !storedEssentials.has(k) && deliveryFor(k) === "PHYSICAL"),
          },
          ipAddress: ip,
        },
        tx,
      );
      return created!.id;
    });
  } catch (error) {
    // Sin solicitud no se conservan copias de los documentos de identidad (Ley 1581).
    await Promise.all([...storedEssentials.values()].map((s) => deletePrivateAdmissionFile(s.storageKey)));
    throw error;
  }
  await Promise.all(
    [...storedEssentials.entries()].map(([docKey, s]) =>
      recordPublicUpload(createdId, ip, { kind: "doc", docKey, sizeBytes: s.sizeBytes }),
    ),
  );

  refresh();
  return {
    status: "success",
    message: `¡Solicitud radicada! Guarda tu código ${trackingCode}: con él subes los documentos que faltan y consultas el avance.`,
    trackingCode,
    guardianDocNumber: input.guardianDocNumber,
    benefits: { earlyBird, sibling: siblingStatus },
  };
}

/** Sube uno de los 8 documentos obligatorios a almacenamiento privado (validando radicado + doc acudiente). */
export async function uploadAdmissionDocumentAction(
  _prev: AdmissionActionState,
  formData: FormData,
): Promise<AdmissionActionState> {
  const trackingCode = (formText(formData, "trackingCode") ?? "").trim().toUpperCase();
  const guardianDocNumber = normalizeDocumentNumber(formText(formData, "guardianDocNumber") ?? "");
  const docKey = formText(formData, "docKey") ?? "";
  const rawFile = formData.get("file");

  if (!trackingCode || guardianDocNumber.length < 5 || !ADMISSION_DOC_KEYS.includes(docKey)) {
    return { status: "error", message: "Datos del expediente inválidos." };
  }
  if (!(rawFile instanceof File) || rawFile.size === 0) {
    return { status: "error", message: "Selecciona un archivo PDF o imagen (máx. 5 MB)." };
  }

  const { ip } = await getRequestMeta();
  if (!(await guardPublicLookup(trackingCode, ip))) {
    return { status: "error", message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };
  }

  const [app] = await db
    .select({ id: admissionApplications.id, status: admissionApplications.status })
    .from(admissionApplications)
    .where(
      and(
        eq(admissionApplications.trackingCode, trackingCode),
        eq(admissionApplications.guardianDocNumber, guardianDocNumber),
      ),
    )
    .limit(1);
  if (!app) {
    await recordFailedPublicLookup(trackingCode, ip, "documento");
    return { status: "error", message: "No encontramos una solicitud con esos datos." };
  }
  if (app.status === "ENROLLED" || app.status === "REJECTED") {
    return { status: "error", message: "Esta solicitud ya fue cerrada y no admite nuevos archivos." };
  }
  if (!(await guardPublicUpload(app.id, ip))) {
    return { status: "error", message: PUBLIC_UPLOAD_BLOCKED_MESSAGE };
  }

  const stored = await savePrivateAdmissionFile(rawFile);
  if (!stored.ok) return { status: "error", message: stored.message };
  await recordPublicUpload(app.id, ip, { kind: "doc", docKey, sizeBytes: stored.sizeBytes });

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(enrollmentDocuments)
      .values({
        applicationId: app.id,
        docKey,
        status: "UPLOADED",
        storageKey: stored.storageKey,
        originalFileName: stored.originalName,
        fileSizeBytes: stored.sizeBytes,
        reviewNote: "",
        uploadedAt: now,
      })
      .onConflictDoUpdate({
        target: [enrollmentDocuments.applicationId, enrollmentDocuments.docKey],
        set: {
          status: "UPLOADED",
          storageKey: stored.storageKey,
          originalFileName: stored.originalName,
          fileSizeBytes: stored.sizeBytes,
          reviewNote: "",
          uploadedAt: now,
        },
      });

    if (app.status === "SUBMITTED") {
      await tx
        .update(admissionApplications)
        .set({ status: "DOCS_REVIEW", updatedAt: now })
        .where(eq(admissionApplications.id, app.id));
    }
  });

  refresh();
  return { status: "success", message: "Documento cargado en almacenamiento seguro para revisión de Secretaría." };
}

/**
 * La familia cambia cómo entregará un documento no esencial: «lo subo después»
 * (ONLINE) o «lo entrego en físico» (PHYSICAL). Se autoriza igual que la carga
 * de archivos (radicado + documento del acudiente, con límite de intentos).
 */
export async function setAdmissionDocDeliveryAction(
  _prev: AdmissionActionState,
  formData: FormData,
): Promise<AdmissionActionState> {
  const trackingCode = (formText(formData, "trackingCode") ?? "").trim().toUpperCase();
  const guardianDocNumber = normalizeDocumentNumber(formText(formData, "guardianDocNumber") ?? "");
  const docKey = formText(formData, "docKey") ?? "";
  const delivery = formText(formData, "delivery");

  if (
    !trackingCode ||
    guardianDocNumber.length < 5 ||
    !ADMISSION_DOC_KEYS.includes(docKey) ||
    ESSENTIAL_ADMISSION_DOC_KEYS.includes(docKey) ||
    (delivery !== "ONLINE" && delivery !== "PHYSICAL")
  ) {
    return { status: "error", message: "No pudimos cambiar la forma de entrega de ese documento." };
  }

  const { ip } = await getRequestMeta();
  if (!(await guardPublicLookup(trackingCode, ip))) {
    return { status: "error", message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };
  }
  const [app] = await db
    .select({ id: admissionApplications.id, status: admissionApplications.status })
    .from(admissionApplications)
    .where(
      and(
        eq(admissionApplications.trackingCode, trackingCode),
        eq(admissionApplications.guardianDocNumber, guardianDocNumber),
      ),
    )
    .limit(1);
  if (!app) {
    await recordFailedPublicLookup(trackingCode, ip, "entrega");
    return { status: "error", message: "No encontramos una solicitud con esos datos." };
  }
  if (app.status === "ENROLLED" || app.status === "REJECTED") {
    return { status: "error", message: "Esta solicitud ya fue cerrada." };
  }

  const updated = await db
    .update(enrollmentDocuments)
    .set({ delivery })
    .where(
      and(
        eq(enrollmentDocuments.applicationId, app.id),
        eq(enrollmentDocuments.docKey, docKey),
        // Un documento ya aprobado no cambia de canal.
        sql`${enrollmentDocuments.status} <> 'APPROVED'`,
      ),
    )
    .returning({ id: enrollmentDocuments.id });
  if (updated.length === 0) {
    return { status: "error", message: "Ese documento ya fue aprobado por Secretaría." };
  }

  await recordAudit({
    actorUserId: null,
    action: "ADMISSION_DOC_DELIVERY_CHANGED",
    entityType: "enrollment_document",
    entityId: updated[0]!.id,
    after: { docKey, delivery },
    ipAddress: ip,
  });

  refresh();
  return {
    status: "success",
    message:
      delivery === "PHYSICAL"
        ? "Listo: Secretaría sabrá que lo llevarás en físico."
        : "Listo: podrás subirlo aquí cuando lo tengas.",
  };
}

/** Registra referencia y comprobante de pago de matrícula (Paso 4 de `/matriculas`). */
export async function uploadAdmissionPaymentAction(
  _prev: AdmissionActionState,
  formData: FormData,
): Promise<AdmissionActionState> {
  const trackingCode = (formText(formData, "trackingCode") ?? "").trim().toUpperCase();
  const guardianDocNumber = normalizeDocumentNumber(formText(formData, "guardianDocNumber") ?? "");
  const channelRaw = formText(formData, "paymentChannel") ?? "";
  const paymentReference = sanitizeAulaText(formText(formData, "paymentReference") ?? "").slice(0, 60);

  const parsedChannel = z.enum(PAYMENT_CHANNELS).safeParse(channelRaw);
  if (!parsedChannel.success) {
    return { status: "error", message: "Selecciona el medio de pago utilizado." };
  }
  if (!trackingCode || guardianDocNumber.length < 5 || paymentReference.length < 3) {
    return { status: "error", message: "Indica la referencia o número de comprobante de pago." };
  }
  if (parsedChannel.data === "PSE" || parsedChannel.data === "CARD") {
    return { status: "error", message: "Los pagos por PSE se confirman solos: no necesitas reportarlos." };
  }

  const { ip: reportIp } = await getRequestMeta();
  const throttle = await checkThrottle({
    action: "PAYMENT_REPORT_SUBMITTED",
    entityType: "admission_payment",
    entityId: trackingCode,
    ip: reportIp,
    policy: PAYMENT_POLICY,
  });
  if (throttle.blocked) {
    return { status: "error", message: "Demasiados intentos seguidos. Intenta de nuevo más tarde." };
  }
  if (!(await guardPublicLookup(trackingCode, reportIp))) {
    return { status: "error", message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };
  }

  const [app] = await db
    .select({
      id: admissionApplications.id,
      status: admissionApplications.status,
      paymentReceiptKey: admissionApplications.paymentReceiptKey,
      paymentReportedAt: admissionApplications.paymentReportedAt,
      paymentVerifiedAt: admissionApplications.paymentVerifiedAt,
      earlyBirdStatus: admissionApplications.earlyBirdStatus,
      siblingClaimStatus: admissionApplications.siblingClaimStatus,
      levelCode: levels.code,
    })
    .from(admissionApplications)
    .innerJoin(grades, eq(grades.id, admissionApplications.targetGradeId))
    .innerJoin(levels, eq(levels.id, grades.levelId))
    .where(
      and(
        eq(admissionApplications.trackingCode, trackingCode),
        eq(admissionApplications.guardianDocNumber, guardianDocNumber),
      ),
    )
    .limit(1);
  if (!app) {
    await recordFailedPublicLookup(trackingCode, reportIp, "pago-matricula");
    return { status: "error", message: "Expediente no encontrado." };
  }
  if (app.paymentVerifiedAt) {
    return { status: "error", message: "Tu pago ya fue verificado por Secretaría. No necesitas volver a enviarlo." };
  }
  // Evita el doble pago: si hay un PSE en curso (últimas 2 h), primero debe resolverse.
  if (await hasPendingOnlinePayment({ kind: "admission", applicationId: app.id })) {
    return {
      status: "error",
      message: "Tienes un pago por PSE en proceso. Espera la confirmación del banco antes de reportar otro pago.",
    };
  }

  let receiptKey = app.paymentReceiptKey;
  const rawFile = formData.get("receipt");
  const hasNewFile = rawFile instanceof File && rawFile.size > 0;
  if (!hasNewFile && !receiptKey) {
    return { status: "error", message: "Adjunta la foto o captura del comprobante para que Secretaría pueda verificar el pago." };
  }
  if (hasNewFile) {
    if (!(await guardPublicUpload(app.id, reportIp))) {
      return { status: "error", message: PUBLIC_UPLOAD_BLOCKED_MESSAGE };
    }
    const stored = await savePrivateAdmissionFile(rawFile, { imagesOnly: true });
    if (!stored.ok) return { status: "error", message: stored.message };
    receiptKey = stored.storageKey;
    await recordPublicUpload(app.id, reportIp, { kind: "pago", sizeBytes: stored.sizeBytes });
  }

  // La PRIMERA fecha de reporte define el pronto pago (reenviar el soporte no la cambia).
  const reportedAt = app.paymentReportedAt ?? new Date();
  const earlyBird = earlyBirdOnPayment(app.earlyBirdStatus, todayInBogota(reportedAt));
  const discounts = effectiveDiscounts({ earlyBird, sibling: app.siblingClaimStatus });
  const fees = calculateAdmissionFees({ levelCode: app.levelCode, ...discounts });
  await db
    .update(admissionApplications)
    .set({
      paymentChannel: parsedChannel.data,
      paymentReference,
      paymentReceiptKey: receiptKey,
      paymentReportedAt: reportedAt,
      paymentReviewNote: "",
      earlyBirdStatus: earlyBird,
      ...discounts,
      estimatedEnrollmentCop: fees.enrollmentFinal,
      estimatedMonthlyCop: fees.monthlyFinal,
      // Una matrícula ya formalizada puede reportar su pago después (queda por verificar).
      status: app.status === "ENROLLED" ? "ENROLLED" : "PAYMENT_REVIEW",
      updatedAt: new Date(),
    })
    .where(eq(admissionApplications.id, app.id));
  await recordAudit({
    actorUserId: null,
    action: "PAYMENT_REPORT_SUBMITTED",
    entityType: "admission_payment",
    entityId: trackingCode,
    after: { applicationId: app.id, channel: parsedChannel.data, referenceCode: paymentReference },
    ipAddress: reportIp,
  });

  refresh();
  return {
    status: "success",
    message: "Soporte de pago registrado. Secretaría validará el ingreso para formalizar la matrícula.",
  };
}

/** Revisa individualmente uno de los 8 documentos (`APPROVED` o `RESUBMIT`) — Coordinación o Secretaría. */
export async function reviewAdmissionDocumentAction(
  _prev: AdmissionActionState,
  formData: FormData,
): Promise<AdmissionActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "enrollment.review")) {
    return { status: "error", message: "No tienes permiso para revisar documentos de admisión." };
  }

  const documentId = formText(formData, "documentId") ?? "";
  const decision = formText(formData, "decision");
  const reviewNote = sanitizeAulaText(formText(formData, "reviewNote") ?? "").slice(0, 300);

  if (!z.uuid().safeParse(documentId).success || (decision !== "APPROVED" && decision !== "RESUBMIT")) {
    return { status: "error", message: "Decisión de revisión inválida." };
  }
  if (decision === "RESUBMIT" && reviewNote.length < 4) {
    return { status: "error", message: "Escribe qué debe corregir la familia al solicitar subsanación." };
  }

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx
      .update(enrollmentDocuments)
      .set({
        status: decision,
        reviewNote: decision === "APPROVED" ? "" : reviewNote,
        reviewedBy: actor.id,
        reviewedAt: new Date(),
      })
      .where(eq(enrollmentDocuments.id, documentId));

    await recordAudit(
      {
        actorUserId: actor.id,
        action: "ADMISSION_DOC_REVIEWED",
        entityType: "enrollment_document",
        entityId: documentId,
        after: { decision, reviewNote },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  return {
    status: "success",
    message: decision === "APPROVED" ? "Documento aprobado." : "Subsanación solicitada a la familia.",
  };
}

/** Aval académico (Coordinación o Secretaría) o rechazo motivado de la solicitud. */
export async function academicDecisionAction(
  _prev: AdmissionActionState,
  formData: FormData,
): Promise<AdmissionActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "enrollment.approve.academic")) {
    return { status: "error", message: "No tienes permiso para emitir aval académico." };
  }

  const applicationId = formText(formData, "applicationId") ?? "";
  const decision = formText(formData, "decision");
  const reviewNotes = sanitizeAulaText(formText(formData, "reviewNotes") ?? "").slice(0, 600);

  if (!z.uuid().safeParse(applicationId).success || (decision !== "ACADEMIC_APPROVED" && decision !== "REJECTED")) {
    return { status: "error", message: "Parámetros de decisión inválidos." };
  }
  if (decision === "REJECTED" && reviewNotes.length < 5) {
    return { status: "error", message: "Indica el motivo del rechazo para trazabilidad." };
  }

  const { ip } = await getRequestMeta();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(admissionApplications)
      .set({
        status: decision,
        academicReviewedBy: actor.id,
        academicReviewedAt: now,
        reviewNotes,
        updatedAt: now,
      })
      .where(eq(admissionApplications.id, applicationId));

    await recordAudit(
      {
        actorUserId: actor.id,
        action: "ADMISSION_ACADEMIC_APPROVED",
        entityType: "admission_application",
        entityId: applicationId,
        after: { status: decision, reviewNotes },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  return {
    status: "success",
    message:
      decision === "ACADEMIC_APPROVED"
        ? "Aval académico otorgado. Lista para formalización de Secretaría."
        : "Solicitud marcada como rechazada.",
  };
}

/**
 * Formaliza la matrícula (EXCLUSIVO `ADMIN` / Secretaría y Rectoría):
 * en una transacción verifica cupo del grupo, crea/reutiliza cuentas de estudiante y
 * acudiente (generando credenciales seguras si son nuevos), vincula `guardian_links`,
 * registra `enrollments` y deja traza `ENROLLMENT_APPROVED`.
 */
export async function formalizeAdmissionAction(
  _prev: AdmissionActionState,
  formData: FormData,
): Promise<AdmissionActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "enrollment.formalize")) {
    return { status: "error", message: "Solo Secretaría o Rectoría pueden formalizar matrículas." };
  }

  const applicationId = formText(formData, "applicationId") ?? "";
  const groupId = formText(formData, "groupId") ?? "";
  if (!z.uuid().safeParse(applicationId).success || !z.uuid().safeParse(groupId).success) {
    return { status: "error", message: "Selecciona un grupo válido para formalizar la matrícula." };
  }

  const [app] = await db
    .select()
    .from(admissionApplications)
    .where(eq(admissionApplications.id, applicationId))
    .limit(1);
  if (!app) return { status: "error", message: "Solicitud no encontrada." };
  if (app.status === "ENROLLED") {
    return { status: "error", message: "Esta solicitud ya fue formalizada anteriormente." };
  }

  const [targetGroup] = await db
    .select({
      id: groups.id,
      name: groups.name,
      academicYearId: groups.academicYearId,
      gradeId: groups.gradeId,
      capacity: groups.capacity,
    })
    .from(groups)
    .where(eq(groups.id, groupId))
    .limit(1);
  if (!targetGroup) return { status: "error", message: "Grupo destino no encontrado." };
  // El estudiante queda en un grupo del grado al que aplicó (Prejardín … Undécimo).
  if (targetGroup.gradeId !== app.targetGradeId) {
    return {
      status: "error",
      message: `El grupo ${targetGroup.name} no corresponde al grado de la solicitud. Elige un grupo de ese grado.`,
    };
  }

  const [enrolledCountRow] = await db
    .select({ total: count() })
    .from(enrollments)
    .where(and(eq(enrollments.groupId, targetGroup.id), eq(enrollments.status, "ACTIVE")));
  if ((enrolledCountRow?.total ?? 0) >= targetGroup.capacity) {
    return {
      status: "error",
      message: `El grupo ${targetGroup.name} alcanzó su cupo máximo (${targetGroup.capacity} estudiantes).`,
    };
  }

  const existingEmails = new Set(
    (await db.select({ email: users.email }).from(users))
      .map((u) => u.email?.toLowerCase())
      .filter((e): e is string => Boolean(e)),
  );

  const issuedCredentials: NonNullable<AdmissionActionState["issuedCredentials"]> = [];
  const { ip } = await getRequestMeta();
  const now = new Date();

  const [activeYear] = await db
    .select({ id: academicYears.id, year: academicYears.year })
    .from(academicYears)
    .where(eq(academicYears.id, targetGroup.academicYearId))
    .limit(1);
  if (!activeYear) return { status: "error", message: "Año lectivo no encontrado." };
  // Una solicitud 2027 solo se formaliza en un grupo 2027 (nunca mueve la matrícula del año en curso).
  if (activeYear.year !== app.targetYear) {
    return {
      status: "error",
      message: `El grupo ${targetGroup.name} es del año ${activeYear.year}. Crea los grupos ${app.targetYear} en Estructura académica y formaliza allí.`,
    };
  }

  // Hashes calculados fuera de la transacción. La cuenta del estudiante nace sin
  // contraseña utilizable: Secretaría da el acceso al aprobarla en Credenciales.
  // El acudiente queda como contacto de la familia SIN acceso al Campus (la familia
  // entra con la cuenta del estudiante y paga en el portal público).
  const [studentLockedHash, guardianLockedHash] = await Promise.all([
    unusablePasswordHash(),
    unusablePasswordHash(),
  ]);

  let chargesCreated = 0;
  let feeReceipt = null as string | null;
  let studentUserId = "";
  await db.transaction(async (tx) => {
    // 1. Estudiante: reutiliza por documento o crea cuenta nueva con contraseña institucional
    // Cuenta automática: usuario `nombre.apellido`, grupo y cursos, «por aprobar» en Credenciales.
    let [student] = await tx
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        documentNumber: users.documentNumber,
        email: users.email,
        username: users.username,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .where(eq(users.documentNumber, app.studentDocNumber))
      .limit(1);

    if (!student) {
      const studentEmail = generateInstitutionalEmail(
        app.studentFirstName,
        app.studentLastName,
        app.studentDocNumber,
        existingEmails,
      );
      const username = await allocateUsername(tx, app.studentFirstName, app.studentLastName);
      const [createdStudent] = await tx
        .insert(users)
        .values({
          documentType: app.studentDocType,
          documentNumber: app.studentDocNumber,
          email: studentEmail,
          username,
          passwordHash: studentLockedHash,
          mustChangePassword: true,
          firstName: app.studentFirstName,
          lastName: app.studentLastName,
          role: "STUDENT",
          isActive: true,
        })
        .returning({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          documentNumber: users.documentNumber,
          email: users.email,
          username: users.username,
          lastLoginAt: users.lastLoginAt,
        });
      student = createdStudent!;
      await queueAccountForApproval(tx, { userId: student.id, actorUserId: actor.id });
      issuedCredentials.push({
        role: "Estudiante",
        fullName: `${app.studentFirstName} ${app.studentLastName}`,
        email: studentEmail,
        documentNumber: app.studentDocNumber,
        username,
        password: null,
        awaitingApproval: true,
      });
    } else if (!student.username) {
      // Renovación de un estudiante sin usuario: se le asigna. Si nunca ha ingresado,
      // también queda por aprobar (sin contraseña utilizable hasta que Secretaría dé el acceso).
      const username = await allocateUsername(tx, student.firstName, student.lastName);
      const neverLoggedIn = student.lastLoginAt === null;
      await tx
        .update(users)
        .set(
          neverLoggedIn
            ? { username, passwordHash: studentLockedHash, mustChangePassword: true }
            : { username },
        )
        .where(eq(users.id, student.id));
      if (neverLoggedIn) await queueAccountForApproval(tx, { userId: student.id, actorUserId: actor.id });
      issuedCredentials.push({
        role: "Estudiante",
        fullName: `${student.firstName} ${student.lastName}`,
        email: student.email ?? "",
        documentNumber: student.documentNumber,
        username,
        password: null,
        awaitingApproval: neverLoggedIn,
      });
    }
    studentUserId = student.id;

    // 2. Acudiente: reutiliza por documento o crea el contacto (sin usuario ni contraseña)
    let [guardian] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.documentNumber, app.guardianDocNumber))
      .limit(1);

    if (!guardian) {
      const guardianEmail = existingEmails.has(app.guardianEmail.toLowerCase())
        ? generateInstitutionalEmail(
            app.guardianFirstName,
            app.guardianLastName,
            app.guardianDocNumber,
            existingEmails,
          )
        : app.guardianEmail.toLowerCase();
      existingEmails.add(guardianEmail);
      const [createdGuardian] = await tx
        .insert(users)
        .values({
          documentType: app.guardianDocType,
          documentNumber: app.guardianDocNumber,
          email: guardianEmail,
          passwordHash: guardianLockedHash,
          firstName: app.guardianFirstName,
          lastName: app.guardianLastName,
          role: "GUARDIAN",
          phone: app.guardianPhone,
          isActive: true,
        })
        .returning({ id: users.id });
      guardian = createdGuardian!;
    }

    // 3. Vínculo familiar
    await tx
      .insert(guardianLinks)
      .values({
        guardianId: guardian.id,
        studentId: student.id,
        relationship: "ACUDIENTE",
        isFinancialResponsible: true,
        canPickUp: true,
      })
      .onConflictDoNothing();

    // 4. Matrícula oficial en el grupo seleccionado
    const [enrollment] = await tx
      .insert(enrollments)
      .values({
        studentId: student.id,
        academicYearId: targetGroup.academicYearId,
        groupId: targetGroup.id,
        status: "ACTIVE",
        enrollmentType: app.applicationType,
        enrolledAt: now,
      })
      .onConflictDoUpdate({
        target: [enrollments.studentId, enrollments.academicYearId],
        set: {
          groupId: targetGroup.id,
          status: "ACTIVE",
          enrollmentType: app.applicationType,
        },
      })
      .returning({ id: enrollments.id });

    // 5. Actualizar solicitud como formalizada
    await tx
      .update(admissionApplications)
      .set({
        status: "ENROLLED",
        existingStudentId: student.id,
        existingGuardianId: guardian.id,
        assignedGroupId: targetGroup.id,
        formalizedEnrollmentId: enrollment!.id,
        formalizedBy: actor.id,
        formalizedAt: now,
        updatedAt: now,
      })
      .where(eq(admissionApplications.id, app.id));

    // 6. Cartera del año: matrícula + 10 pensiones con los descuentos aprobados.
    chargesCreated = await createAdmissionCharges(tx, {
      enrollmentId: enrollment!.id,
      groupId: targetGroup.id,
      hasEarlyBirdDiscount: app.hasEarlyBirdDiscount,
      hasSiblingDiscount: app.hasSiblingDiscount,
    });
    if (app.paymentVerifiedAt && app.paymentChannel && app.paymentReference) {
      feeReceipt = await recordVerifiedEnrollmentPayment(tx, {
        enrollmentId: enrollment!.id,
        amountCop: app.paymentAmountCop ?? app.estimatedEnrollmentCop,
        channel: app.paymentChannel,
        referenceCode: app.paymentReference,
        recordedBy: app.paymentVerifiedBy ?? actor.id,
        paidAt: app.paymentReportedAt ?? now,
      });
    }

    await recordAudit(
      {
        actorUserId: actor.id,
        action: "ENROLLMENT_APPROVED",
        entityType: "admission_application",
        entityId: app.id,
        after: {
          trackingCode: app.trackingCode,
          groupId: targetGroup.id,
          enrollmentId: enrollment!.id,
          newAccountsCreated: issuedCredentials.length,
          credentialsIssued: issuedCredentials.map((c) => ({ role: c.role, username: c.username ?? null })),
          chargesCreated,
          feeReceipt,
        },
        ipAddress: ip,
      },
      tx,
    );
  });

  // El Aula Virtual se organiza por grupo: matricularlo en el grupo lo inscribe en sus cursos.
  const [courseRow] = await db
    .select({ total: count() })
    .from(courseAssignments)
    .where(eq(courseAssignments.groupId, targetGroup.id));
  const courseCount = courseRow?.total ?? 0;

  refresh();
  return {
    status: "success",
    studentUserId,
    message: `¡Matrícula formalizada en el grupo ${targetGroup.name}!${
      courseCount > 0 ? ` Queda inscrito(a) en ${courseCount} cursos del Aula Virtual.` : ""
    }${
      chargesCreated > 0 ? ` Se crearon ${chargesCreated} cobros en cartera.` : ""
    }${feeReceipt ? ` Matrícula pagada · Recibo ${feeReceipt}.` : app.paymentVerifiedAt ? "" : " El pago de matrícula sigue pendiente."}${
      issuedCredentials.some((c) => c.awaitingApproval)
        ? " La cuenta del estudiante quedó creada y pendiente de aprobación en Credenciales."
        : issuedCredentials.length > 0
          ? " Las credenciales están abajo."
          : ""
    }`,
    issuedCredentials,
  };
}

/**
 * Secretaría aprueba o rechaza un descuento de hermanos que quedó en revisión.
 * Recalcula el valor a pagar y deja registro en la auditoría.
 */
export async function reviewSiblingDiscountAction(formData: FormData): Promise<void> {
  const actor = await requirePermission("enrollment.formalize");
  const parsed = z
    .object({ applicationId: z.uuid(), decision: z.enum(["VERIFIED", "REJECTED"]) })
    .safeParse({ applicationId: formText(formData, "applicationId"), decision: formText(formData, "decision") });
  if (!parsed.success) return;
  const { applicationId, decision } = parsed.data;

  const [app] = await db
    .select({
      earlyBirdStatus: admissionApplications.earlyBirdStatus,
      siblingClaimStatus: admissionApplications.siblingClaimStatus,
      status: admissionApplications.status,
      levelCode: levels.code,
    })
    .from(admissionApplications)
    .innerJoin(grades, eq(grades.id, admissionApplications.targetGradeId))
    .innerJoin(levels, eq(levels.id, grades.levelId))
    .where(eq(admissionApplications.id, applicationId))
    .limit(1);
  if (!app || app.status === "ENROLLED" || app.siblingClaimStatus === "NOT_REQUESTED") return;

  const discounts = effectiveDiscounts({ earlyBird: app.earlyBirdStatus, sibling: decision });
  const fees = calculateAdmissionFees({ levelCode: app.levelCode, ...discounts });
  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx
      .update(admissionApplications)
      .set({
        siblingClaimStatus: decision,
        siblingReviewedBy: actor.id,
        siblingReviewedAt: new Date(),
        ...discounts,
        estimatedEnrollmentCop: fees.enrollmentFinal,
        estimatedMonthlyCop: fees.monthlyFinal,
        updatedAt: new Date(),
      })
      .where(eq(admissionApplications.id, applicationId));
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "ADMISSION_DISCOUNT_REVIEWED",
        entityType: "admission_application",
        entityId: applicationId,
        before: { sibling: app.siblingClaimStatus },
        after: { sibling: decision, monthlyCop: fees.monthlyFinal },
        ipAddress: ip,
      },
      tx,
    );
  });
  refresh();
}

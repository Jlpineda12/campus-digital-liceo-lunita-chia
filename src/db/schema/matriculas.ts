import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { EARLY_BIRD_STATUSES, SIBLING_CLAIM_STATUSES } from "@/modules/matriculas/discount-policy";
import { PAYMENT_CHANNELS, type PaymentChannel } from "@/modules/pagos/channels";
import { createdAt, id, isoDate, timestamptz } from "./_helpers";
import { academicYears, grades, groups, users } from "./core";
import { documentType, enrollmentType } from "./enums";
import { enrollments } from "./siga";

/* ---------------------------------------------------------------------------
   Fase 4: Admisiones / Matrículas en Línea y Cartera Escolar
   --------------------------------------------------------------------------- */

export const ADMISSION_STATUSES = [
  "SUBMITTED",
  "DOCS_REVIEW",
  "ACADEMIC_APPROVED",
  "PAYMENT_REVIEW",
  "ENROLLED",
  "REJECTED",
] as const;
export type AdmissionStatus = (typeof ADMISSION_STATUSES)[number];
export const admissionStatus = pgEnum("admission_status", ADMISSION_STATUSES);

/** Estados verificables de los descuentos (ver modules/matriculas/discount-policy.ts). */
export const earlyBirdStatus = pgEnum("early_bird_status", EARLY_BIRD_STATUSES);
export const siblingClaimStatus = pgEnum("sibling_claim_status", SIBLING_CLAIM_STATUSES);

export const ADMISSION_DOC_STATUSES = [
  "PENDING",
  "UPLOADED",
  "APPROVED",
  "RESUBMIT",
] as const;
export type AdmissionDocStatus = (typeof ADMISSION_DOC_STATUSES)[number];
export const admissionDocStatus = pgEnum("admission_doc_status", ADMISSION_DOC_STATUSES);

/** Canal de entrega elegido por la familia: subirlo en línea o llevarlo en físico a Secretaría. */
export const ADMISSION_DOC_DELIVERIES = ["ONLINE", "PHYSICAL"] as const;
export type AdmissionDocDelivery = (typeof ADMISSION_DOC_DELIVERIES)[number];
export const admissionDocDelivery = pgEnum("admission_doc_delivery", ADMISSION_DOC_DELIVERIES);

export const BILLING_CHARGE_TYPES = [
  "ENROLLMENT_FEE",
  "TUITION",
  "TRANSPORT",
  "OTHER",
] as const;
export type BillingChargeType = (typeof BILLING_CHARGE_TYPES)[number];
export const billingChargeType = pgEnum("billing_charge_type", BILLING_CHARGE_TYPES);

export const BILLING_CHARGE_STATUSES = [
  "PENDING",
  "PARTIAL",
  "PAID",
  "OVERDUE",
  "WAIVED",
] as const;
export type BillingChargeStatus = (typeof BILLING_CHARGE_STATUSES)[number];
export const billingChargeStatus = pgEnum("billing_charge_status", BILLING_CHARGE_STATUSES);

export { PAYMENT_CHANNELS, type PaymentChannel };
export const paymentChannel = pgEnum("payment_channel", PAYMENT_CHANNELS);

/** Seguimiento del registro del estudiante en el SIMAT (MEN). */
export const SIMAT_STATUSES = ["PENDING", "REPORTED", "OBSERVED"] as const;
export type SimatStatus = (typeof SIMAT_STATUSES)[number];
export const simatStatus = pgEnum("simat_status", SIMAT_STATUSES);

/** Reporte de pago hecho por la familia (llave Bre-B, Nequi, transferencia). */
export const PAYMENT_REPORT_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type PaymentReportStatus = (typeof PAYMENT_REPORT_STATUSES)[number];
export const paymentReportStatus = pgEnum("payment_report_status", PAYMENT_REPORT_STATUSES);

/** Estados de una transacción en la pasarela (Wompi: PSE, Nequi, tarjeta). */
export const ONLINE_PAYMENT_STATUSES = ["PENDING", "APPROVED", "DECLINED", "VOIDED", "ERROR"] as const;
export type OnlinePaymentStatus = (typeof ONLINE_PAYMENT_STATUSES)[number];
export const onlinePaymentStatus = pgEnum("online_payment_status", ONLINE_PAYMENT_STATUSES);

/** Solicitud de matrícula (Familia Nueva o Renovación) con consentimiento Ley 1581. */
export const admissionApplications = pgTable(
  "admission_applications",
  {
    id: id(),
    /** Código legible de seguimiento (ej. ADM-2027-4821). */
    trackingCode: text("tracking_code").notNull().unique(),
    targetYear: smallint("target_year").notNull().default(2027),
    applicationType: enrollmentType("application_type").notNull(),
    status: admissionStatus("status").notNull().default("SUBMITTED"),
    targetGradeId: uuid("target_grade_id")
      .notNull()
      .references(() => grades.id),
    /** Usuario estudiante existente cuando es Renovación (o creado al formalizar). */
    existingStudentId: uuid("existing_student_id").references(() => users.id, { onDelete: "set null" }),
    existingGuardianId: uuid("existing_guardian_id").references(() => users.id, { onDelete: "set null" }),
    // Datos del aspirante / estudiante
    studentFirstName: text("student_first_name").notNull(),
    studentLastName: text("student_last_name").notNull(),
    studentDocType: documentType("student_doc_type").notNull(),
    studentDocNumber: text("student_doc_number").notNull(),
    studentBirthDate: isoDate("student_birth_date"),
    studentEps: text("student_eps").notNull().default(""),
    studentBloodType: text("student_blood_type").notNull().default(""),
    previousSchool: text("previous_school").notNull().default(""),
    // Variables de caracterización para el SIMAT (ver modules/matriculas/simat.ts).
    // Las sensibles (etnia, discapacidad, víctima) admiten "No informa" (Ley 1581, art. 6).
    studentSex: text("student_sex"),
    birthCountry: text("birth_country"),
    birthDepartment: text("birth_department"),
    birthMunicipality: text("birth_municipality"),
    residenceMunicipality: text("residence_municipality"),
    residenceZone: text("residence_zone"),
    socioeconomicStratum: smallint("socioeconomic_stratum"),
    sisbenGroup: text("sisben_group"),
    ethnicGroup: text("ethnic_group"),
    disabilityType: text("disability_type"),
    conflictVictim: text("conflict_victim"),
    // Variables adicionales del Anexo 5A del SIMAT (las completa Secretaría).
    /** Municipio donde se expidió el documento ("MUNICIPIO, DEPARTAMENTO" de la DIVIPOLA). */
    docIssuePlace: text("doc_issue_place"),
    /** 1 desplazado, 2 desvinculado de grupos armados, 3 hijo de desmovilizados. */
    conflictVictimType: text("conflict_victim_type"),
    /** Último municipio expulsor (solo desplazamiento). */
    displacementPlace: text("displacement_place"),
    /** Código SIMAT del pueblo indígena (ej. 46 Muisca). */
    indigenousPeopleCode: text("indigenous_people_code"),
    /** Ajuste manual de repitencia: "S" / "N"; vacío = automático. */
    simatRepeating: text("simat_repeating"),
    /** Situación del año anterior: 0 no estudió, 1 aprobó, 2 reprobó; vacío = automático. */
    simatPrevYearStatus: text("simat_prev_year_status"),
    // Datos del acudiente / responsable financiero
    guardianFirstName: text("guardian_first_name").notNull(),
    guardianLastName: text("guardian_last_name").notNull(),
    guardianDocType: documentType("guardian_doc_type").notNull(),
    guardianDocNumber: text("guardian_doc_number").notNull(),
    guardianEmail: text("guardian_email").notNull(),
    guardianPhone: text("guardian_phone").notNull(),
    address: text("address").notNull().default(""),
    // Descuentos: estado verificable + bandera efectiva derivada (nunca autodeclarada)
    earlyBirdStatus: earlyBirdStatus("early_bird_status").notNull().default("NOT_ELIGIBLE"),
    siblingClaimStatus: siblingClaimStatus("sibling_claim_status").notNull().default("NOT_REQUESTED"),
    /** Documento del hermano(a) que declara la familia. */
    siblingReferenceDoc: text("sibling_reference_doc"),
    /** Evidencia para Secretaría (no se muestra a la familia). */
    siblingVerificationNote: text("sibling_verification_note"),
    siblingReviewedBy: uuid("sibling_reviewed_by").references(() => users.id, { onDelete: "set null" }),
    siblingReviewedAt: timestamptz("sibling_reviewed_at"),
    hasSiblingDiscount: boolean("has_sibling_discount").notNull().default(false),
    hasEarlyBirdDiscount: boolean("has_early_bird_discount").notNull().default(false),
    estimatedEnrollmentCop: integer("estimated_enrollment_cop").notNull().default(0),
    estimatedMonthlyCop: integer("estimated_monthly_cop").notNull().default(0),
    // Consentimiento Ley 1581 (Habeas Data de menores)
    habeasDataAcceptedAt: timestamptz("habeas_data_accepted_at").notNull(),
    habeasDataIp: text("habeas_data_ip"),
    habeasDataVersion: text("habeas_data_version").notNull().default("2026-v1"),
    // Soporte de pago de matrícula (almacenamiento privado)
    paymentChannel: paymentChannel("payment_channel"),
    paymentReference: text("payment_reference"),
    paymentReceiptKey: text("payment_receipt_key"),
    /** Fecha en que la familia reportó el pago: define si el pronto pago se confirma. */
    paymentReportedAt: timestamptz("payment_reported_at"),
    paymentVerifiedAt: timestamptz("payment_verified_at"),
    /** Secretaría que confirmó el ingreso del pago de matrícula. */
    paymentVerifiedBy: uuid("payment_verified_by").references(() => users.id, { onDelete: "set null" }),
    /** Monto realmente recibido según el extracto (puede diferir del estimado). */
    paymentAmountCop: integer("payment_amount_cop"),
    /** Soporte rechazado: la familia debe volver a reportar el pago. */
    paymentRejectedAt: timestamptz("payment_rejected_at"),
    /** Observación de Secretaría sobre el soporte de pago (visible para la familia). */
    paymentReviewNote: text("payment_review_note").notNull().default(""),
    // Revisión Coordinación y Formalización Secretaría
    academicReviewedBy: uuid("academic_reviewed_by").references(() => users.id, { onDelete: "set null" }),
    academicReviewedAt: timestamptz("academic_reviewed_at"),
    reviewNotes: text("review_notes").notNull().default(""),
    assignedGroupId: uuid("assigned_group_id").references(() => groups.id, { onDelete: "set null" }),
    formalizedEnrollmentId: uuid("formalized_enrollment_id").references(() => enrollments.id, {
      onDelete: "set null",
    }),
    formalizedBy: uuid("formalized_by").references(() => users.id, { onDelete: "set null" }),
    formalizedAt: timestamptz("formalized_at"),
    // Registro en el SIMAT (lo hace Secretaría en sistemamatriculas.gov.co)
    simatStatus: simatStatus("simat_status").notNull().default("PENDING"),
    simatReportedAt: timestamptz("simat_reported_at"),
    simatReportedBy: uuid("simat_reported_by").references(() => users.id, { onDelete: "set null" }),
    simatNote: text("simat_note").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("admission_applications_simat_idx").on(t.targetYear, t.simatStatus),
    index("admission_applications_status_idx").on(t.status, t.createdAt),
    index("admission_applications_guardian_doc_idx").on(t.guardianDocNumber),
    index("admission_applications_student_doc_idx").on(t.studentDocNumber),
  ],
);

/** Bitácora de los 8 documentos de matrícula por solicitud (2 esenciales al radicar; el resto después o en físico). */
export const enrollmentDocuments = pgTable(
  "enrollment_documents",
  {
    id: id(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => admissionApplications.id, { onDelete: "cascade" }),
    docKey: text("doc_key").notNull(),
    status: admissionDocStatus("status").notNull().default("PENDING"),
    delivery: admissionDocDelivery("delivery").notNull().default("ONLINE"),
    storageKey: text("storage_key"),
    originalFileName: text("original_file_name"),
    fileSizeBytes: integer("file_size_bytes"),
    reviewNote: text("review_note").notNull().default(""),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamptz("reviewed_at"),
    uploadedAt: timestamptz("uploaded_at"),
  },
  (t) => [uniqueIndex("enrollment_documents_app_key_uq").on(t.applicationId, t.docKey)],
);

/* ---------------------------------------------------------------------------
   Cartera y Pagos Escolares (SIGA Financiero)
   --------------------------------------------------------------------------- */

export const billingCharges = pgTable(
  "billing_charges",
  {
    id: id(),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    chargeType: billingChargeType("charge_type").notNull(),
    /** 0 = Matrícula, 2..11 = Febrero..Noviembre */
    billingMonth: smallint("billing_month").notNull().default(0),
    concept: text("concept").notNull(),
    amountCop: integer("amount_cop").notNull(),
    discountCop: integer("discount_cop").notNull().default(0),
    paidCop: integer("paid_cop").notNull().default(0),
    dueDate: isoDate("due_date").notNull(),
    status: billingChargeStatus("status").notNull().default("PENDING"),
    createdAt: createdAt(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("billing_charges_enrollment_concept_uq").on(
      t.enrollmentId,
      t.chargeType,
      t.billingMonth,
    ),
    index("billing_charges_year_status_idx").on(t.academicYearId, t.status),
    index("billing_charges_enrollment_idx").on(t.enrollmentId, t.dueDate),
  ],
);

export const billingPayments = pgTable(
  "billing_payments",
  {
    id: id(),
    chargeId: uuid("charge_id")
      .notNull()
      .references(() => billingCharges.id, { onDelete: "cascade" }),
    amountCop: integer("amount_cop").notNull(),
    channel: paymentChannel("channel").notNull(),
    referenceCode: text("reference_code").notNull(),
    receiptNumber: text("receipt_number").notNull().unique(),
    notes: text("notes").notNull().default(""),
    recordedBy: uuid("recorded_by").references(() => users.id, { onDelete: "set null" }),
    paidAt: timestamptz("paid_at").notNull().defaultNow(),
  },
  (t) => [index("billing_payments_charge_idx").on(t.chargeId, t.paidAt)],
);

/* ---------------------------------------------------------------------------
   Recaudo: medios de pago del colegio, reportes de las familias y pasarela PSE
   --------------------------------------------------------------------------- */

/**
 * Datos de recaudo que ven las familias (fila única, id = 1). Los secretos de la
 * pasarela NUNCA se guardan aquí: viven en variables de entorno del servidor.
 */
export const paymentSettings = pgTable("payment_settings", {
  id: smallint("id").primaryKey().default(1),
  breBKeyType: text("bre_b_key_type").notNull().default(""),
  breBKey: text("bre_b_key").notNull().default(""),
  nequiNumber: text("nequi_number").notNull().default(""),
  bankName: text("bank_name").notNull().default(""),
  bankAccountType: text("bank_account_type").notNull().default(""),
  bankAccountNumber: text("bank_account_number").notNull().default(""),
  accountHolder: text("account_holder").notNull().default(""),
  holderNit: text("holder_nit").notNull().default(""),
  /** Día del mes en que vence la pensión (1–28). */
  tuitionDueDay: smallint("tuition_due_day").notNull().default(10),
  instructions: text("instructions").notNull().default(""),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
}, (t) => [check("payment_settings_singleton", sql`${t.id} = 1`)]);

/** Pago que la familia dice haber hecho; Secretaría lo coteja con el extracto. */
export const paymentReports = pgTable(
  "payment_reports",
  {
    id: id(),
    chargeId: uuid("charge_id")
      .notNull()
      .references(() => billingCharges.id, { onDelete: "cascade" }),
    reportedBy: uuid("reported_by").references(() => users.id, { onDelete: "set null" }),
    channel: paymentChannel("channel").notNull(),
    referenceCode: text("reference_code").notNull(),
    amountCop: integer("amount_cop").notNull(),
    paidOn: isoDate("paid_on").notNull(),
    receiptKey: text("receipt_key"),
    status: paymentReportStatus("status").notNull().default("PENDING"),
    reviewNote: text("review_note").notNull().default(""),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamptz("reviewed_at"),
    billingPaymentId: uuid("billing_payment_id").references(() => billingPayments.id, { onDelete: "set null" }),
    /**
     * Pago de varios meses con un solo comprobante: un reporte por cuota, todos
     * con el mismo lote. Secretaría los verifica o rechaza juntos.
     */
    batchId: uuid("batch_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("payment_reports_status_idx").on(t.status, t.createdAt),
    index("payment_reports_batch_idx").on(t.batchId),
    index("payment_reports_charge_idx").on(t.chargeId),
    index("payment_reports_reporter_idx").on(t.reportedBy, t.createdAt),
    // La misma referencia bancaria no puede reportarse dos veces para un cobro.
    uniqueIndex("payment_reports_charge_ref_uq")
      .on(t.chargeId, t.referenceCode)
      .where(sql`${t.status} <> 'REJECTED'`),
  ],
);

/**
 * Transacción en línea (Wompi: PSE, Nequi, tarjeta). Se crea al iniciar el pago
 * y solo se abona en cartera cuando la pasarela la confirma (evento firmado o
 * consulta con la llave privada). El monto se compara con el esperado.
 */
export const onlinePayments = pgTable(
  "online_payments",
  {
    id: id(),
    reference: text("reference").notNull().unique(),
    provider: text("provider").notNull().default("WOMPI"),
    chargeId: uuid("charge_id").references(() => billingCharges.id, { onDelete: "set null" }),
    applicationId: uuid("application_id").references(() => admissionApplications.id, { onDelete: "set null" }),
    amountCop: integer("amount_cop").notNull(),
    status: onlinePaymentStatus("status").notNull().default("PENDING"),
    providerTxId: text("provider_tx_id"),
    paymentMethod: text("payment_method"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    billingPaymentId: uuid("billing_payment_id").references(() => billingPayments.id, { onDelete: "set null" }),
    appliedAt: timestamptz("applied_at"),
    /** Motivo cuando la pasarela aprobó algo que no cuadra (monto o moneda). */
    anomaly: text("anomaly"),
    createdAt: createdAt(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("online_payments_status_idx").on(t.status, t.createdAt),
    uniqueIndex("online_payments_provider_tx_uq").on(t.providerTxId),
  ],
);

/**
 * Cuotas que cubre un pago en línea. Un pago de varios meses tiene una fila por
 * mes con lo que le corresponde; `online_payments.charge_id` guarda la primera.
 */
export const onlinePaymentItems = pgTable(
  "online_payment_items",
  {
    id: id(),
    onlinePaymentId: uuid("online_payment_id")
      .notNull()
      .references(() => onlinePayments.id, { onDelete: "cascade" }),
    chargeId: uuid("charge_id")
      .notNull()
      .references(() => billingCharges.id, { onDelete: "cascade" }),
    amountCop: integer("amount_cop").notNull(),
    position: smallint("position").notNull(),
  },
  (t) => [
    uniqueIndex("online_payment_items_payment_charge_uq").on(t.onlinePaymentId, t.chargeId),
    index("online_payment_items_charge_idx").on(t.chargeId),
    check("online_payment_items_amount_chk", sql`${t.amountCop} > 0`),
  ],
);

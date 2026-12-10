import { z } from "zod";
import {
  DISABILITY_TYPES,
  ETHNIC_GROUPS,
  RESIDENCE_ZONES,
  SISBEN_GROUPS,
  STUDENT_SEXES,
  VICTIM_OPTIONS,
} from "./simat";

const place = z
  .string()
  .trim()
  .max(80)
  .regex(/^[\p{L}\s.,()'-]*$/u, "Usa solo letras en los lugares.")
  .transform((v) => (v ? v : null));

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.union([z.enum(values), z.literal("")]).transform((v) => (v ? v : null));

/** Variables SIMAT del formulario (todas opcionales al radicar; Secretaría completa). */
export const simatFieldsSchema = z.object({
  studentSex: optionalEnum(STUDENT_SEXES),
  birthCountry: place,
  birthDepartment: place,
  birthMunicipality: place,
  residenceMunicipality: place,
  residenceZone: optionalEnum(RESIDENCE_ZONES),
  socioeconomicStratum: z
    .union([z.coerce.number().int().min(1).max(6), z.literal("")])
    .transform((v) => (v === "" ? null : v)),
  sisbenGroup: optionalEnum(SISBEN_GROUPS),
  ethnicGroup: optionalEnum(ETHNIC_GROUPS),
  disabilityType: optionalEnum(DISABILITY_TYPES),
  conflictVictim: optionalEnum(VICTIM_OPTIONS),
});
export type SimatFields = z.output<typeof simatFieldsSchema>;

export const SIMAT_FIELD_KEYS = [
  "studentSex",
  "birthCountry",
  "birthDepartment",
  "birthMunicipality",
  "residenceMunicipality",
  "residenceZone",
  "socioeconomicStratum",
  "sisbenGroup",
  "ethnicGroup",
  "disabilityType",
  "conflictVictim",
] as const satisfies readonly (keyof SimatFields)[];

export function readSimatFields(formData: FormData) {
  const raw: Record<string, string> = {};
  for (const key of SIMAT_FIELD_KEYS) {
    const v = formData.get(key);
    raw[key] = typeof v === "string" ? v : "";
  }
  if (raw.birthCountry) raw.birthCountry = raw.birthCountry.toUpperCase();
  return simatFieldsSchema.safeParse(raw);
}

const code = (values: readonly string[]) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || values.includes(v), "Opción inválida.")
    .transform((v) => (v ? v : null));

/** Variables del Anexo 5A que solo completa Secretaría (no están en el formulario de la familia). */
export const simatExtraSchema = z.object({
  docIssuePlace: place,
  conflictVictimType: code(["1", "2", "3"]),
  displacementPlace: place,
  indigenousPeopleCode: z
    .string()
    .trim()
    .regex(/^(\d{2})?$/, "Pueblo indígena inválido.")
    .transform((v) => (v ? v : null)),
  simatRepeating: code(["S", "N"]),
  simatPrevYearStatus: code(["0", "1", "2"]),
});
export type SimatExtraFields = z.output<typeof simatExtraSchema>;

export const SIMAT_EXTRA_KEYS = [
  "docIssuePlace",
  "conflictVictimType",
  "displacementPlace",
  "indigenousPeopleCode",
  "simatRepeating",
  "simatPrevYearStatus",
] as const satisfies readonly (keyof SimatExtraFields)[];

export function readSimatExtraFields(formData: FormData) {
  const raw: Record<string, string> = {};
  for (const key of SIMAT_EXTRA_KEYS) {
    const v = formData.get(key);
    raw[key] = typeof v === "string" ? v : "";
  }
  return simatExtraSchema.safeParse(raw);
}

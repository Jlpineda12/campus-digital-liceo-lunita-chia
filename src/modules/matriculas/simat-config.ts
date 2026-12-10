import type { SimatInstitution } from "./simat-anexo5a";

/**
 * Datos del Liceo Lunita de Chía en el SIMAT/DUE. Los valores por defecto salen
 * de "Datos del colegio" del SIGA (DANE 325175032467, privado, calendario A,
 * jornada completa, una sede). Se pueden ajustar sin tocar código con las
 * variables SIMAT_DANE, SIMAT_CONS_SEDE, SIMAT_JORNADA y SIMAT_METODOLOGIA.
 *
 * CONS_SEDE: la ayuda del SIMAT indica que en el sector no oficial es el DANE
 * seguido de "00". Compáralo con la ficha de la sede en el SIMAT antes del
 * primer cargue; si allí aparece otro consecutivo (p. ej. …01), configúralo.
 */
export function simatInstitution(): SimatInstitution {
  const daneCode = (process.env.SIMAT_DANE ?? "325175032467").trim();
  return {
    daneCode,
    municipalityCode: "25175",
    sedeConsecutive: (process.env.SIMAT_CONS_SEDE ?? `${daneCode}00`).trim(),
    shiftCode: (process.env.SIMAT_JORNADA ?? "1").trim(),
    methodologyCode: (process.env.SIMAT_METODOLOGIA ?? "1").trim(),
  };
}

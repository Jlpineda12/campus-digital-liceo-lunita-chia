/**
 * Reglas puras del pago de varios meses (sin base de datos: se prueban solas).
 *
 * La familia elige una cuota y cuántos meses quiere pagar desde ella. Los meses
 * deben ser SEGUIDOS en el calendario de cuotas pendientes: no se puede pagar
 * octubre y diciembre dejando noviembre en medio.
 */

/** Matrícula + febrero a noviembre: nunca hay más de 11 cuotas en un año. */
export const MAX_MONTHS_PER_PAYMENT = 11;

/**
 * `pendingOrdered`: ids de las cuotas pendientes de la matrícula en el orden del
 * calendario. `chosen`: ids elegidos, en ese mismo orden. Es válido si `chosen`
 * es un tramo continuo de `pendingOrdered`.
 */
export function isConsecutiveSelection(pendingOrdered: readonly string[], chosen: readonly string[]): boolean {
  if (chosen.length === 0 || chosen.length > MAX_MONTHS_PER_PAYMENT) return false;
  if (new Set(chosen).size !== chosen.length) return false;
  const start = pendingOrdered.indexOf(chosen[0]!);
  if (start < 0) return false;
  return chosen.every((id, i) => pendingOrdered[start + i] === id);
}

export interface ChargeShare {
  chargeId: string;
  pendingCop: number;
}

/**
 * Reparte un monto recibido entre los meses, en orden: cada mes recibe hasta su
 * saldo y lo que sobra pasa al siguiente. `leftoverCop` es lo que excede la
 * suma de los saldos (posible doble pago: se revisa y se devuelve aparte).
 */
export function allocateInOrder(
  amountCop: number,
  shares: readonly ChargeShare[],
): { allocations: Array<{ chargeId: string; amountCop: number }>; leftoverCop: number } {
  let left = Math.max(0, Math.trunc(amountCop));
  const allocations = shares.map((s) => {
    const take = Math.min(left, Math.max(0, s.pendingCop));
    left -= take;
    return { chargeId: s.chargeId, amountCop: take };
  });
  return { allocations, leftoverCop: left };
}

/** «Pensión febrero» o «Pensión febrero + 2 meses más». */
export function monthsLabel(concepts: readonly string[]): string {
  if (concepts.length <= 1) return concepts[0] ?? "";
  const extra = concepts.length - 1;
  return `${concepts[0]} + ${extra} ${extra === 1 ? "mes" : "meses"} más`;
}

export interface RunCharge {
  id: string;
  pendingCop: number;
  /** Tiene un pago por verificar o en proceso: no se puede incluir en otro pago. */
  busy?: boolean;
}

/**
 * Meses que la familia puede sumar al pago a partir de la cuota que abrió: esa
 * cuota y las siguientes con saldo, en orden, hasta la primera que ya tenga un
 * pago en camino (no se puede saltar). `ordered` va en el orden del calendario.
 */
export function payableRun<T extends RunCharge>(ordered: readonly T[], startId: string): T[] {
  const pending = ordered.filter((c) => c.pendingCop > 0);
  const start = pending.findIndex((c) => c.id === startId);
  if (start < 0) return [];
  const run: T[] = [pending[start]!];
  for (const c of pending.slice(start + 1)) {
    if (c.busy || run.length >= MAX_MONTHS_PER_PAYMENT) break;
    run.push(c);
  }
  return run;
}

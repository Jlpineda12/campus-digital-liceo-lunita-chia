/**
 * Formato de fecha/hora igual en el servidor y en el navegador.
 *
 * Node y los navegadores traen versiones distintas de ICU y React lo detecta
 * como error de hidratación:
 * - uno escribe «7:13 p. m.» con espacio fino (U+202F) y el otro con espacio duro (U+00A0);
 * - al unir fecha larga y hora, Node pone «28 de noviembre de 2026, 7:13 p. m.» y
 *   Chrome «… a las 7:13 p. m.». Por eso fecha y hora se formatean por separado y
 *   se unen siempre con « · ».
 * Además, sin `timeZone` el servidor (UTC en la nube) y el navegador (Bogotá)
 * mostrarían horas distintas.
 */
const DATE_KEYS = ["weekday", "era", "year", "month", "day", "dateStyle"] as const;
const TIME_KEYS = ["hour", "minute", "second", "fractionalSecondDigits", "dayPeriod", "timeStyle", "hour12", "hourCycle", "timeZoneName"] as const;

function pick(options: Intl.DateTimeFormatOptions, keys: readonly string[]): Intl.DateTimeFormatOptions {
  return Object.fromEntries(Object.entries(options).filter(([k]) => keys.includes(k)));
}

const clean = (text: string) => text.replace(/[  ]/g, " ");

export function stableDateTimeFormat(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): { format(date: Date | number): string } {
  const base: Intl.DateTimeFormatOptions = { timeZone: options.timeZone ?? "America/Bogota" };
  const keys = Object.keys(options);
  const hasDate = keys.some((k) => (DATE_KEYS as readonly string[]).includes(k));
  const hasTime = keys.some((k) => ["hour", "minute", "second", "timeStyle"].includes(k));

  if (hasDate && hasTime) {
    const dateFmt = new Intl.DateTimeFormat(locale, { ...base, ...pick(options, DATE_KEYS) });
    const timeFmt = new Intl.DateTimeFormat(locale, { ...base, ...pick(options, TIME_KEYS) });
    return { format: (date) => `${clean(dateFmt.format(date))} · ${clean(timeFmt.format(date))}` };
  }
  const fmt = new Intl.DateTimeFormat(locale, { ...base, ...options });
  return { format: (date) => clean(fmt.format(date)) };
}

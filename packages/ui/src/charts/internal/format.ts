/** Formatting helpers for chart labels and accessible summaries. Pure functions. */

export type DateInput = Date | string | number;

/** Epoch milliseconds for a date-like input, or NaN when it cannot be parsed. */
export function toTime(input: DateInput): number {
  if (input instanceof Date) return input.getTime();
  if (typeof input === 'number') return Number.isFinite(input) ? input : Number.NaN;
  if (typeof input === 'string' && input.trim() !== '') return new Date(input).getTime();
  return Number.NaN;
}

/** Number with at most `maxFractionDigits` decimals, no trailing zeros, real minus sign. */
export function formatNumber(value: number, maxFractionDigits = 1): string {
  if (!Number.isFinite(value)) return '';
  const factor = Math.pow(10, maxFractionDigits);
  // Half away from zero (so −1.25 → −1.3, like 1.25 → 1.3); EPSILON absorbs binary noise such as 1.005.
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * factor * (1 + Number.EPSILON))) / factor;
  const text = (Object.is(rounded, -0) ? 0 : rounded).toFixed(maxFractionDigits).replace(/\.?0+$/, '');
  return text.startsWith('-') ? `−${text.slice(1)}` : text;
}

/** Signed number for deltas: "+3.2", "−1.5", "0". */
export function formatSigned(value: number, maxFractionDigits = 1): string {
  const text = formatNumber(value, maxFractionDigits);
  if (text === '' || text === '0') return text;
  return value > 0 ? `+${text}` : text;
}

const dayMonth = new Map<string, Intl.DateTimeFormat>();

function formatter(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let f = dayMonth.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, options);
    dayMonth.set(key, f);
  }
  return f;
}

/** Short date for axis ticks, e.g. "3 Mar" (user locale). */
export function formatShortDate(date: Date): string {
  return formatter('short', { day: 'numeric', month: 'short' }).format(date);
}

/** Full date for tooltips and summaries, e.g. "3 Mar 2026" (user locale). */
export function formatLongDate(date: Date): string {
  return formatter('long', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

/** Joins words as "a", "a and b", "a, b and c". */
export function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

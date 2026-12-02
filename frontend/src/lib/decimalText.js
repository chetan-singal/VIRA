/*
 * Text helpers for money and quantity boxes. They never add, multiply or round: they only decide
 * which characters may stay in a box and whether two texts read as the same number.
 */

/** Keeps digits, one dot, at most two decimals and at most `wholeDigits` digits before the dot. */
export function limitMoney(text, wholeDigits = 8) {
  const cleaned = String(text ?? '').replace(/[^\d.]/g, '');
  const [whole, ...rest] = cleaned.split('.');
  const kept = whole.slice(0, wholeDigits);
  if (rest.length === 0) return kept;
  return `${kept}.${rest.join('').slice(0, 2)}`;
}

/** Keeps digits only, at most `max` of them (Qty). */
export function limitDigits(text, max = 6) {
  return String(text ?? '').replace(/\D/g, '').slice(0, max);
}

/**
 * Strips leading and trailing zeros so 500, 500.0 and 0500.00 read the same.
 * A text with no digit (empty, or just a dot) gives an empty text, which is never the same as 0.
 */
export function normalizeDecimal(text) {
  const t = String(text ?? '').trim();
  if (!/\d/.test(t)) return '';
  const [whole = '', fraction = ''] = t.split('.');
  const w = whole.replace(/^0+/, '') || '0';
  const f = fraction.replace(/0+$/, '');
  return f === '' ? w : `${w}.${f}`;
}

/** True when two texts read as the same number. */
export function sameDecimal(a, b) {
  return normalizeDecimal(a) === normalizeDecimal(b);
}

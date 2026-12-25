/** At most 999,999,999.99, far inside the safe integers. */
const PLAIN = /^(\d{0,9})(?:[.,](\d{0,2}))?$/;
const GROUPED =
  /^(\d{1,3})(?:([.,])\d{3})(?:\2\d{3})?(?:(?!\2)[.,](\d{0,2}))?$/;

/**
 * Reads an amount as typed into integer cents; comma and point both work.
 * Returns null for anything unclear, such as `1.234`, instead of guessing.
 */
export function parseCents(text: string): number | null {
  const typed = text.replace(/\s/g, '');
  const plain = PLAIN.exec(typed);
  if (plain && /\d/.test(typed)) {
    return toCents(plain[1], plain[2]);
  }
  const grouped = GROUPED.exec(typed);
  if (grouped && grouped[3] !== undefined) {
    const whole = typed.slice(0, typed.length - grouped[3].length - 1);
    return toCents(whole.replace(/[.,]/g, ''), grouped[3]);
  }
  return null;
}

function toCents(whole: string, fraction = ''): number {
  return Number(whole || '0') * 100 + Number(fraction.padEnd(2, '0'));
}

/** `1234.50 €` in the phone's own notation. */
export function formatMoney(
  cents: number,
  locale = navigator.language,
): string {
  const amount = (cents / 100).toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${amount}\u00a0€`;
}

/** An amount as it would be typed, for prefilling an input. */
export function formatInput(
  cents: number,
  locale = navigator.language,
): string {
  const separator = (1.5).toLocaleString(locale).includes(',') ? ',' : '.';
  const fraction = String(cents % 100).padStart(2, '0');
  return `${Math.floor(cents / 100)}${separator}${fraction}`;
}

export interface Halves {
  readonly payer: number;
  readonly other: number;
}

/** Splits in half; the payer bears an odd cent. */
export function splitInHalf(cents: number): Halves {
  const other = Math.floor(cents / 2);
  return { payer: cents - other, other };
}

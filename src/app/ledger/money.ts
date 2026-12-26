/** Far inside the safe integers. */
const MAX = 99_999_999_999;
/** At most `MAX`. */
const PLAIN = /^(\d{0,9})(?:[.,](\d{0,2}))?$/;
const GROUPED =
  /^(\d{1,3})(?:([.,])\d{3})(?:\2\d{3})?(?:(?!\2)[.,](\d{0,2}))?$/;
/** Spaces between thousands; the narrow and no-break ones are in `\s` too. */
const SPACED = /^\d{1,3}(?:\s\d{3})+(?:[.,]\d*)?$/;

/**
 * Reads an amount as typed into integer cents; comma and point both work, a € may be
 * there.
 * Returns null for anything unclear, such as `1.234`, instead of guessing.
 */
export function parseCents(text: string): number | null {
  const typed = bare(text);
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

/**
 * Why an amount is refused, by what it could mean: `1.23 € / 1,234.00 € ?`.
 * Null if it is clear, or empty.
 */
export function refusalOf(
  text: string,
  locale = navigator.language,
): string | null {
  if (text.trim() === '' || parseCents(text) !== null) return null;
  const typed = bare(text);
  const decimal = /^(\d+)[.,](\d{2})\d+$/.exec(typed);
  const spaced = /^(\d+)\s(\d{2})$/.exec(typed);
  const whole = /^(\d+|\d{1,3}([.,])\d{3}(\2\d{3})*)$/.test(typed);
  const readings = [
    ...(decimal ? [toCents(decimal[1], decimal[2])] : []),
    ...(spaced
      ? [toCents(spaced[1], spaced[2]), toCents(spaced[1] + spaced[2])]
      : []),
    ...(whole ? [toCents(typed.replace(/[.,]/g, ''))] : []),
  ];
  const least = readings[0];
  if (least === undefined) {
    const shown = typed.length > 20 ? `${typed.slice(0, 20)}…` : typed;
    return `${shown} ≠ ${formatMoney(0, locale)}`;
  }
  return least > MAX
    ? `${formatMoney(least, locale)} > ${formatMoney(MAX, locale)}`
    : `${readings.map((cents) => formatMoney(cents, locale)).join(' / ')} ?`;
}

/** Without a € and the spaces that are clear; any other stays, to be refused. */
function bare(text: string): string {
  const typed = text.trim().replace(/^€|€$/, '').trim();
  return SPACED.test(typed) ? typed.replace(/\s/g, '') : typed;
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

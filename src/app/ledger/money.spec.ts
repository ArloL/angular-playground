import {
  formatInput,
  formatMoney,
  parseCents,
  refusalOf,
  splitInHalf,
} from './money';

describe('parseCents', () => {
  for (const [text, cents] of [
    ['12', 1200],
    ['12,5', 1250],
    ['12.5', 1250],
    ['12,', 1200],
    ['0,01', 1],
    [',5', 50],
    ['.05', 5],
    [' 7.10 ', 710],
    ['1.234,56', 123456],
    ['1,234.56', 123456],
    ['1.234.567,8', 123456780],
    // Floating point would give 113.99999999999999.
    ['1.14', 114],
    ['19.99', 1999],
    ['999999999.99', 99999999999],
    ['0', 0],
    ['12.40\u00a0€', 1240],
    ['€ 1.234,56', 123456],
    ['1 234,50', 123450],
    ['1\u00a0234\u00a0567.5', 123456750],
    ['1\u202f234,50\u00a0€', 123450],
    ['1 234', 123400],
  ] as const) {
    it(`reads "${text}" as ${cents}`, () => {
      expect(parseCents(text)).toBe(cents);
    });
  }

  for (const text of [
    '',
    ',',
    'abc',
    '-5',
    '1e3',
    '1.234',
    '1,234,567',
    '1.234',
    '12.345',
    '1.2.3',
    '1.234.56',
    '9999999999',
    '€',
    '1€2',
    '12 40',
    '12\u00a040',
    '12\u202f40',
    '1 23,50',
    '1234 567',
    '1 234.567,50',
    '1,5 0',
  ]) {
    it(`refuses "${text}"`, () => {
      expect(parseCents(text)).toBeNull();
    });
  }
});

describe('refusalOf', () => {
  for (const [text, reason] of [
    ['1.234', '1.23 € / 1,234.00 € ?'],
    ['12,345 €', '12.34 € / 12,345.00 € ?'],
    ['0.2599', '0.25 € ?'],
    ['1,234,567', '1,234,567.00 € ?'],
    ['9999999999', '9,999,999,999.00 € > 999,999,999.99 €'],
    ['1.2.3', '1.2.3 ≠ 0.00 €'],
    ['12 40', '12.40 € / 1,240.00 € ?'],
    ['12\u202f40 €', '12.40 € / 1,240.00 € ?'],
    ['1 23,50', '1 23,50 ≠ 0.00 €'],
  ] as const) {
    it(`says why "${text}" is refused`, () => {
      expect(refusalOf(text, 'en')?.replaceAll('\u00a0', ' ')).toBe(reason);
    });
  }

  it('says nothing about clear amounts and none', () => {
    expect(refusalOf('12.40 €')).toBeNull();
    expect(refusalOf(' ')).toBeNull();
  });
});

describe('formatting', () => {
  it('always shows two decimals', () => {
    expect(formatMoney(1250, 'en')).toBe('12.50\u00a0€');
    expect(formatMoney(123456, 'de')).toBe('1.234,56\u00a0€');
  });

  it('prefills an input with something that reads back the same', () => {
    expect(formatInput(123405, 'de')).toBe('1234,05');
    for (const cents of [0, 1, 99, 100, 123456]) {
      expect(parseCents(formatInput(cents, 'en'))).toBe(cents);
      expect(parseCents(formatInput(cents, 'de'))).toBe(cents);
    }
  });
});

describe('splitInHalf', () => {
  it('gives an odd cent to the payer', () => {
    expect(splitInHalf(1001)).toEqual({ payer: 501, other: 500 });
    expect(splitInHalf(1)).toEqual({ payer: 1, other: 0 });
  });

  it('always adds up', () => {
    for (let cents = 0; cents < 500; cents++) {
      const { payer, other } = splitInHalf(cents);
      expect(payer + other).toBe(cents);
    }
  });
});

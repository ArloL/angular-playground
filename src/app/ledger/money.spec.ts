import { formatInput, formatMoney, parseCents, splitInHalf } from './money';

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
  ]) {
    it(`refuses "${text}"`, () => {
      expect(parseCents(text)).toBeNull();
    });
  }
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

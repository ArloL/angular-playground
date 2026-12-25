import { formatPlainDate, toPlainDate } from './plain-date';

describe('plain dates', () => {
  it('takes the local day, just before and after midnight', () => {
    expect(toPlainDate(new Date(2026, 0, 31, 23, 59))).toBe('2026-01-31');
    expect(toPlainDate(new Date(2026, 1, 1, 0, 1))).toBe('2026-02-01');
  });

  it('shows the day that was stored', () => {
    expect(formatPlainDate('2026-03-01', '2026-12-25', 'en-US')).toBe(
      'Sun, Mar 1',
    );
    expect(formatPlainDate('2025-12-31', '2026-01-01', 'en-US')).toBe(
      'Wed, Dec 31, 2025',
    );
  });
});

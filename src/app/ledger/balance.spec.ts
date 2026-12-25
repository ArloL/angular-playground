import { balanceFor } from './balance';
import { LedgerRecord, Row } from './records';

const expense = (payer: string, a: number, b: number): LedgerRecord => ({
  format: 1,
  kind: 'expense',
  shares: { a, b },
  category: 'other',
  note: '',
  date: '2026-01-01',
  payer,
  created: 0,
});

const payment = (
  payer: string,
  receiver: string,
  amount: number,
): LedgerRecord => ({
  format: 1,
  kind: 'payment',
  payer,
  receiver,
  amount,
  date: '2026-01-01',
  created: 0,
});

const opening = (debtor: string, amount: number): LedgerRecord => ({
  format: 1,
  kind: 'opening',
  balance: { debtor, amount },
});

function expectBalance(records: LedgerRecord[], forA: number) {
  const rows: Row[] = records.map((current, index) => ({
    id: String(index),
    current,
  }));
  expect(balanceFor('a', rows)).toBe(forA);
  expect(balanceFor('b', rows)).toBe(forA === 0 ? 0 : -forA);
}

describe('balance', () => {
  it('is zero without entries', () => expectBalance([], 0));

  it('owes the payer the share of the other', () => {
    expectBalance([expense('a', 501, 500)], 500);
    expectBalance([expense('b', 300, 700)], -300);
  });

  it('is unchanged by an expense for the payer alone', () =>
    expectBalance([expense('a', 1000, 0)], 0));

  it('nets expenses against each other', () =>
    expectBalance([expense('a', 500, 500), expense('b', 700, 700)], -200));

  it('counts the starting balance', () => {
    expectBalance([opening('b', 1234)], 1234);
    expectBalance([opening('a', 1234)], -1234);
  });

  it('is settled by a payment of the open balance', () =>
    expectBalance([expense('a', 500, 500), payment('b', 'a', 500)], 0));

  it('ignores deleted records', () =>
    expectBalance(
      [
        expense('a', 500, 500),
        { format: 1, kind: 'expense', deleted: true },
        { format: 1, kind: 'payment', deleted: true },
      ],
      500,
    ));
});

import {
  Expense,
  isLive,
  Opening,
  Payment,
  RecordId,
  Row,
  totalOf,
} from './records';

/** By how much a record changes what the other person owes `me`, in cents. */
export function effectOn(
  me: RecordId,
  record: Expense | Payment | Opening,
): number {
  switch (record.kind) {
    case 'expense': {
      const mine = record.shares[me] ?? 0;
      return record.payer === me ? totalOf(record) - mine : -mine;
    }
    case 'payment':
      return record.payer === me ? record.amount : -record.amount;
    case 'opening':
      return record.balance.debtor === me
        ? -record.balance.amount
        : record.balance.amount;
  }
}

/** What the other person owes `me`; negative if `me` owes. */
export function balanceFor(me: RecordId, rows: Iterable<Row>): number {
  let balance = 0;
  for (const row of rows) {
    if (
      isLive(row, 'expense') ||
      isLive(row, 'payment') ||
      isLive(row, 'opening')
    ) {
      balance += effectOn(me, row.current);
    }
  }
  return balance;
}

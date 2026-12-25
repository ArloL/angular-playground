import { PlainDate } from './plain-date';

/** 128 random bits as 22 characters of base64url. */
export type RecordId = string;

export function newId(): RecordId {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

/** Cents each person bears. The amount of an expense is their sum. */
export type Shares = Readonly<Record<RecordId, number>>;

// Sync will merge records field by field. Values that only make sense together
// are therefore one field: `shares` (with the amount) and `balance`.

export interface Person {
  readonly format: 1;
  readonly kind: 'person';
  readonly name: string;
}

export interface Expense {
  readonly format: 1;
  readonly kind: 'expense';
  readonly shares: Shares;
  readonly category: string;
  readonly note: string;
  readonly date: PlainDate;
  readonly payer: RecordId;
  /** Milliseconds since 1970; orders the entries of a day. */
  readonly created: number;
}

export interface Payment {
  readonly format: 1;
  readonly kind: 'payment';
  readonly payer: RecordId;
  readonly receiver: RecordId;
  readonly amount: number;
  readonly date: PlainDate;
  readonly created: number;
}

/**
 * What one owed the other before the first entry. Written once, with the
 * people, so that two phones can't each add one.
 */
export interface Opening {
  readonly format: 1;
  readonly kind: 'opening';
  readonly balance: { readonly debtor: RecordId; readonly amount: number };
}

export type LiveRecord = Person | Expense | Payment | Opening;

export interface Tombstone {
  readonly format: 1;
  readonly kind: LiveRecord['kind'];
  readonly deleted: true;
}

export type LedgerRecord = LiveRecord | Tombstone;

/** A record as stored; `current` is what sync will encrypt and send. */
export interface Row<T extends LedgerRecord = LedgerRecord> {
  readonly id: RecordId;
  readonly current: T;
}

export function isDeleted(record: LedgerRecord): record is Tombstone {
  return 'deleted' in record;
}

export function isLive<K extends LiveRecord['kind']>(
  row: Row,
  kind: K,
): row is Row<Extract<LiveRecord, { kind: K }>> {
  return row.current.kind === kind && !isDeleted(row.current);
}

export function totalOf(expense: Expense): number {
  return Object.values(expense.shares).reduce((sum, share) => sum + share, 0);
}

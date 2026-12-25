import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
} from '@angular/core';
import { balanceFor } from './balance';
import { Changes, LedgerDatabase } from './ledger-database';
import { PlainDate } from './plain-date';
import {
  Expense,
  isDeleted,
  isLive,
  LedgerRecord,
  LiveRecord,
  newId,
  Opening,
  Payment,
  Person,
  RecordId,
  Row,
} from './records';

export type Entry = Row<Expense> | Row<Payment>;

export interface People {
  readonly me: Row<Person>;
  readonly other: Row<Person>;
}

export type ExpenseFields = Omit<Expense, 'format' | 'kind' | 'created'>;

/** The record was deleted before a change to it could be saved. */
export class RecordGoneError extends Error {
  public override readonly name = 'RecordGoneError';
}

/**
 * The expenses of two people, kept in IndexedDB and mirrored in signals. A
 * change shows only once it is stored; every method that writes can reject.
 */
@Injectable({ providedIn: 'root' })
export class Ledger {
  private database = inject(LedgerDatabase);
  private channel = new BroadcastChannel('apezzi');

  private rows = signal<ReadonlyMap<RecordId, Row>>(new Map());
  private meId = signal<RecordId | null>(null);

  private loadState = signal<'loading' | 'ready' | 'failed'>('loading');
  public readonly state = this.loadState.asReadonly();

  /** Null until the two names have been entered. */
  public readonly people = computed<People | null>(() => {
    const people = this.live('person');
    const me = people.find(({ id }) => id === this.meId());
    const other = people.find(({ id }) => id !== this.meId());
    return me && other ? { me, other } : null;
  });

  public readonly opening = computed<Row<Opening> | null>(
    () => this.live('opening')[0] ?? null,
  );

  /** Expenses and payments, newest first. */
  public readonly entries = computed<Entry[]>(() =>
    [...this.live('expense'), ...this.live('payment')].sort(
      (a, b) =>
        compare(b.current.date, a.current.date) ||
        b.current.created - a.current.created ||
        compare(a.id, b.id),
    ),
  );

  /** What the other person owes me, in cents; negative if I owe. */
  public readonly balance = computed(() => {
    const me = this.meId();
    return me === null ? 0 : balanceFor(me, this.rows().values());
  });

  constructor() {
    // Another tab, or the installed app beside the browser, wrote something.
    this.channel.onmessage = () => this.load();
    inject(DestroyRef).onDestroy(() => this.channel.close());
  }

  public async load(): Promise<void> {
    try {
      const { rows, me } = await this.database.read();
      this.rows.set(new Map(rows.map((row) => [row.id, row])));
      this.meId.set(me);
      this.loadState.set('ready');
    } catch (error) {
      console.error(error);
      this.loadState.set('failed');
    }
  }

  /**
   * Enters the two people, or renames them, given as they were `before`; `me`
   * is one of the two names.
   */
  public async savePeople(
    names: readonly [string, string],
    me: 0 | 1,
    before: People | null = null,
  ): Promise<void> {
    if (before) {
      const rows = [before.me, before.other];
      await this.write({
        edit: rows.map((row, index) => changeOf(row, { name: names[index] })),
        me: rows[me].id,
      });
      return;
    }
    const rows = names.map((name) =>
      newRow<Person>({ format: 1, kind: 'person', name }),
    );
    await this.write({
      add: [
        ...rows,
        newRow<Opening>({
          format: 1,
          kind: 'opening',
          balance: { debtor: rows[0].id, amount: 0 },
        }),
      ],
      me: rows[me].id,
    });
  }

  public async addExpense(fields: ExpenseFields): Promise<void> {
    await this.write({
      add: [
        newRow<Expense>({
          format: 1,
          kind: 'expense',
          ...fields,
          created: Date.now(),
        }),
      ],
    });
  }

  /** Writes only the fields that differ from `before`. */
  public async updateExpense(
    before: Row<Expense>,
    fields: ExpenseFields,
  ): Promise<void> {
    await this.write({ edit: [changeOf(before, fields)] });
  }

  /** Records that the open balance, as shown, was paid. */
  public async settle(balance: number, date: PlainDate): Promise<void> {
    const people = this.people();
    if (!people || balance === 0) {
      return;
    }
    const [payer, receiver] =
      balance > 0 ? [people.other, people.me] : [people.me, people.other];
    await this.write({
      add: [
        newRow<Payment>({
          format: 1,
          kind: 'payment',
          payer: payer.id,
          receiver: receiver.id,
          amount: Math.abs(balance),
          date,
          created: Date.now(),
        }),
      ],
    });
  }

  public async saveOpening(balance: Opening['balance']): Promise<void> {
    const opening = this.opening();
    if (opening) {
      await this.write({ edit: [changeOf(opening, { balance })] });
    }
  }

  public async delete(entry: Entry): Promise<void> {
    await this.write({
      edit: [
        {
          id: entry.id,
          apply: () => ({
            format: 1,
            kind: entry.current.kind,
            deleted: true,
          }),
        },
      ],
    });
  }

  /** Everything that is not deleted, as JSON. */
  public export(now = new Date()): string {
    const records = [...this.rows().values()]
      .filter(({ current }) => !isDeleted(current))
      .map(({ id, current }) => ({ id, ...current }));
    return JSON.stringify(
      {
        app: 'apezzi',
        format: 1,
        exported: now.toISOString(),
        me: this.meId(),
        records,
      },
      null,
      2,
    );
  }

  private live<K extends LiveRecord['kind']>(kind: K) {
    return [...this.rows().values()].filter((row) => isLive(row, kind));
  }

  private async write(changes: Changes): Promise<void> {
    const written = await this.database.write(changes);
    this.rows.update(
      (rows) =>
        new Map([...rows, ...written.map((row) => [row.id, row] as const)]),
    );
    if (changes.me !== undefined) {
      this.meId.set(changes.me);
    }
    this.channel.postMessage('changed');
  }
}

function newRow<T extends LiveRecord>(current: T): Row<T> {
  return { id: newId(), current };
}

/** Sets only the changed fields, so that nobody else's change is undone. */
function changeOf<T extends LiveRecord>(before: Row<T>, fields: Partial<T>) {
  const known = new Map<string, unknown>(Object.entries(before.current));
  const changed = Object.fromEntries(
    Object.entries(fields).filter(
      ([key, value]) => !same(known.get(key), value),
    ),
  );
  return {
    id: before.id,
    apply: (current: LedgerRecord | undefined): LedgerRecord => {
      if (!current || isDeleted(current)) {
        throw new RecordGoneError();
      }
      return { ...current, ...changed };
    },
  };
}

function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    return a === b;
  }
  const left = Object.entries(a);
  const right = new Map(Object.entries(b));
  return (
    left.length === right.size &&
    left.every(([key, value]) => right.get(key) === value)
  );
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

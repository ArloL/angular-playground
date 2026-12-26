import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
} from '@angular/core';
import { Subject } from 'rxjs';
import { Invite } from '../sync/invite';
import { SyncState, SyncStep, SyncStore } from '../sync/sync-store';
import { balanceFor } from './balance';
import {
  Changes,
  Contents,
  LedgerDatabase,
  Membership,
} from './ledger-database';
import { PlainDate } from './plain-date';
import {
  Expense,
  idAfter,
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

/**
 * A payment of the whole balance, before it is recorded. Its id depends only on
 * the payments known here. So if both phones settle without knowing of the
 * other's payment, they write the same record, and sync makes one of the two.
 */
export interface Settlement {
  readonly id: RecordId;
  readonly payer: RecordId;
  readonly receiver: RecordId;
  readonly amount: number;
}

/** The record was deleted before a change to it could be saved. */
export class RecordGoneError extends Error {
  public override readonly name = 'RecordGoneError';
}

/**
 * The expenses of two people, kept in IndexedDB and mirrored in signals. A
 * change shows only once it is stored; every method that writes can reject.
 */
@Injectable({ providedIn: 'root' })
export class Ledger implements SyncStore {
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

  private currentInvite = signal<Invite | null>(null, {
    equal: (a, b) => a?.space === b?.space,
  });
  /** Of the space this phone syncs with, once it shares. */
  public readonly invite = this.currentInvite.asReadonly();

  private ownChanges = new Subject<void>();
  /** Something was entered or changed on this phone. */
  public readonly changed = this.ownChanges.asObservable();

  constructor() {
    // Another tab, or the installed app beside the browser, wrote something.
    this.channel.onmessage = () => this.load();
    inject(DestroyRef).onDestroy(() => this.channel.close());
  }

  public async load(): Promise<void> {
    try {
      this.showAll(await this.database.read());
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

  /** Whether it was ever stored, even if it is deleted by now. */
  public has(id: RecordId): boolean {
    return this.rows().has(id);
  }

  /** Does nothing if `id` is stored already, so that a repeat can't add two. */
  public async addExpense(
    fields: ExpenseFields,
    id: RecordId = newId(),
  ): Promise<void> {
    await this.write({
      edit: [
        {
          id,
          apply: (current) =>
            current ?? {
              format: 1,
              kind: 'expense',
              ...fields,
              created: Date.now(),
            },
        },
      ],
      needs: [fields.payer, ...Object.keys(fields.shares)],
    });
  }

  /** Writes only the fields that differ from `before`. */
  public async updateExpense(
    before: Row<Expense>,
    fields: ExpenseFields,
  ): Promise<void> {
    await this.write({ edit: [changeOf(before, fields)] });
  }

  /** The payment that would settle the balance; null if there is none. */
  public settlement(): Settlement | null {
    const people = this.people();
    const opening = this.opening();
    const balance = this.balance();
    if (!people || !opening || balance === 0) {
      return null;
    }
    const [payer, receiver] =
      balance > 0 ? [people.other, people.me] : [people.me, people.other];
    let steps = 1;
    while (this.rows().has(idAfter(opening.id, steps))) {
      steps++;
    }
    return {
      id: idAfter(opening.id, steps),
      payer: payer.id,
      receiver: receiver.id,
      amount: Math.abs(balance),
    };
  }

  /**
   * Records that a settlement, as shown, was paid; does nothing if the other
   * phone's record of it arrived in the meantime.
   */
  public async settle(
    { id, ...payment }: Settlement,
    date: PlainDate,
  ): Promise<void> {
    await this.write({
      edit: [
        {
          id,
          apply: (current) =>
            current ?? {
              format: 1,
              kind: 'payment',
              ...payment,
              date,
              created: Date.now(),
            },
        },
      ],
      needs: [payment.payer, payment.receiver],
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

  /** The invite to this ledger; the first call makes it a shared one. */
  public async share(invite: Invite): Promise<Invite> {
    const stored = await this.database.share(invite);
    this.currentInvite.set(stored);
    this.channel.postMessage('changed');
    return stored;
  }

  /** Puts a shared ledger in the place of everything on this phone. */
  public async join(membership: Membership): Promise<void> {
    this.showAll(await this.database.replace(membership));
    this.channel.postMessage('changed');
  }

  /** For sync; see `SyncStore`. */
  public async transact<T>(
    step: (state: SyncState) => SyncStep<T>,
  ): Promise<T> {
    const { result, written } = await this.database.sync(step);
    if (written.length) {
      this.show(written);
      this.channel.postMessage('changed');
    }
    return result;
  }

  private live<K extends LiveRecord['kind']>(kind: K) {
    return [...this.rows().values()].filter((row) => isLive(row, kind));
  }

  private async write(changes: Changes): Promise<void> {
    this.show(await this.database.write(changes));
    if (changes.me !== undefined) {
      this.meId.set(changes.me);
    }
    this.channel.postMessage('changed');
    this.ownChanges.next();
  }

  private show(written: readonly Row[]) {
    this.rows.update(
      (rows) =>
        new Map([...rows, ...written.map((row) => [row.id, row] as const)]),
    );
  }

  private showAll({ rows, me, invite }: Contents) {
    this.rows.set(new Map(rows.map((row) => [row.id, row])));
    this.meId.set(me);
    this.currentInvite.set(invite);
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

import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { IDBFactory } from 'fake-indexeddb';
import { Ledger } from './ledger';
import { LedgerDatabase } from './ledger-database';
import { newId, Row, Expense } from './records';

/** A new start of the app on the same phone. */
async function start(): Promise<Ledger> {
  TestBed.resetTestingModule();
  const ledger = TestBed.inject(Ledger);
  await ledger.load();
  return ledger;
}

function dinner(ledger: Ledger) {
  const { me, other } = ledger.people()!;
  return {
    shares: { [me.id]: 501, [other.id]: 500 },
    category: 'dining',
    note: 'Dinner',
    date: '2026-03-01',
    payer: me.id,
  };
}

function firstExpense(ledger: Ledger): Row<Expense> {
  return ledger.entries()[0] as Row<Expense>;
}

describe('Ledger', () => {
  let ledger: Ledger;

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    ledger = await start();
    await ledger.savePeople(['Robin', 'Sam'], 1);
  });

  it('starts empty', async () => {
    globalThis.indexedDB = new IDBFactory();
    const empty = await start();
    expect(empty.state()).toBe('ready');
    expect(empty.people()).toBeNull();
    expect(empty.entries()).toEqual([]);
  });

  it('keeps everything over a reload', async () => {
    await ledger.addExpense(dinner(ledger));
    await ledger.saveOpening({
      debtor: ledger.people()!.me.id,
      amount: 2000,
    });
    const reloaded = await start();
    expect(reloaded.people()!.me.current.name).toBe('Sam');
    expect(reloaded.people()!.other.current.name).toBe('Robin');
    expect(reloaded.entries()).toEqual(ledger.entries());
    expect(firstExpense(reloaded).current.note).toBe('Dinner');
    expect(reloaded.balance()).toBe(500 - 2000);
  });

  it('keeps a deletion as a tombstone', async () => {
    await ledger.addExpense(dinner(ledger));
    const { id } = firstExpense(ledger);
    await ledger.delete(firstExpense(ledger));
    expect(ledger.entries()).toEqual([]);

    const reloaded = await start();
    expect(reloaded.entries()).toEqual([]);
    expect(reloaded.balance()).toBe(0);
    const { rows } = await TestBed.inject(LedgerDatabase).read();
    expect(rows.find((row) => row.id === id)).toEqual({
      id,
      current: { format: 1, kind: 'expense', deleted: true },
    });
  });

  it('writes only the fields that changed', async () => {
    await ledger.addExpense(dinner(ledger));
    const before = firstExpense(ledger);
    await ledger.updateExpense(before, { ...dinner(ledger), note: 'Lunch' });
    // Still knows only the first state, as an open form would.
    await ledger.updateExpense(before, {
      ...dinner(ledger),
      date: '2026-03-02',
    });
    expect(firstExpense(await start()).current).toEqual({
      ...before.current,
      note: 'Lunch',
      date: '2026-03-02',
    });
  });

  it('does not bring a deleted expense back by an edit', async () => {
    await ledger.addExpense(dinner(ledger));
    const before = firstExpense(ledger);
    await ledger.delete(before);
    await expect(
      ledger.updateExpense(before, { ...dinner(ledger), note: 'Lunch' }),
    ).rejects.toThrow();
    expect((await start()).entries()).toEqual([]);
  });

  it('settles the open balance, whoever owes', async () => {
    await ledger.addExpense(dinner(ledger));
    await ledger.settle(ledger.balance(), '2026-03-02');
    expect(ledger.balance()).toBe(0);
    const { me, other } = ledger.people()!;
    expect(ledger.entries()[0].current).toMatchObject({
      kind: 'payment',
      payer: other.id,
      receiver: me.id,
      amount: 500,
    });

    await ledger.addExpense({ ...dinner(ledger), payer: other.id });
    expect(ledger.balance()).toBe(-501);
    await ledger.settle(ledger.balance(), '2026-03-02');
    expect((await start()).balance()).toBe(0);
  });

  it('sorts by day, then by time of entry, newest first', async () => {
    const now = vi.spyOn(Date, 'now');
    for (const [note, date, created] of [
      ['b', '2026-03-01', 1],
      ['c', '2026-03-01', 2],
      ['a', '2026-02-28', 3],
    ] as const) {
      now.mockReturnValue(created);
      await ledger.addExpense({ ...dinner(ledger), note, date });
    }
    now.mockRestore();
    const notes = ledger
      .entries()
      .map(({ current }) => (current.kind === 'expense' ? current.note : ''));
    expect(notes).toEqual(['c', 'b', 'a']);
  });

  it('renames people and changes who is me without new records', async () => {
    const { me, other } = ledger.people()!;
    await ledger.savePeople(['Samuel', 'Robin'], 1, { me, other });
    expect(ledger.people()!.me.id).toBe(other.id);
    expect(ledger.people()!.other).toEqual({
      id: me.id,
      current: { ...me.current, name: 'Samuel' },
    });
  });

  it('keeps a name that was changed elsewhere', async () => {
    const opened = ledger.people()!;
    await ledger.savePeople(['Samuel', 'Robin'], 0, opened);
    await ledger.savePeople(['Sam', 'Robin'], 1, opened);
    expect(ledger.people()!.other.current.name).toBe('Samuel');
  });

  it('reopens a connection that was lost', async () => {
    const transaction = vi
      .spyOn(IDBDatabase.prototype, 'transaction')
      .mockImplementationOnce(() => {
        throw new DOMException('closing', 'InvalidStateError');
      });
    await ledger.addExpense(dinner(ledger));
    transaction.mockRestore();
    expect((await start()).entries().length).toBe(1);
  });

  it('rejects and shows nothing new when storing fails', async () => {
    const put = vi
      .spyOn(IDBObjectStore.prototype, 'put')
      .mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
    await expect(ledger.addExpense(dinner(ledger))).rejects.toThrow('full');
    put.mockRestore();
    expect(ledger.entries()).toEqual([]);
  });

  it('exports what is there, without deleted records', async () => {
    await ledger.addExpense(dinner(ledger));
    await ledger.addExpense({ ...dinner(ledger), note: 'Oops' });
    const oops = ledger
      .entries()
      .find(({ current }) => 'note' in current && current.note === 'Oops')!;
    await ledger.delete(oops);
    const exported = JSON.parse(ledger.export());
    expect(exported.me).toBe(ledger.people()!.me.id);
    expect(
      exported.records.map((record: { kind: string }) => record.kind).sort(),
    ).toEqual(['expense', 'opening', 'person', 'person']);
  });

  it('makes ids of 128 random bits', () => {
    expect(newId()).toMatch(/^[\w-]{22}$/);
    expect(newId()).not.toBe(newId());
  });
});

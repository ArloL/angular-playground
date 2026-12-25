import { encodeBase64Url } from './base64url';
import { createInvite } from './invite';
import { sameValue, SyncRecord } from './sync-record';
import { expense, Fault, FakeDevice, newId } from './testing/fake-device';
import { FakeServer } from './testing/fake-server';

const RUNS = 30;
const STEPS = 80;

interface Options {
  readonly devices: number;
  readonly restores: boolean;
  /** Phones change only what they have in its latest state. */
  readonly knowing: boolean;
}

/**
 * Numbers from a seed (mulberry32). A failing seed fails again only mostly, as
 * WebCrypto decides who comes first.
 */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

class Simulation {
  public readonly server = new FakeServer();
  public readonly devices: FakeDevice[];
  /** The latest state of every expense, whichever phone it is on. */
  public readonly latest = new Map<string, SyncRecord>();
  public readonly deleted = new Set<string>();
  /** Every amount, split and payer that was ever entered. */
  public readonly money = new Set<string>();
  public lostAnswers = 0;
  public restored = 0;
  public damaged = 0;
  private deletions = 0;

  private readonly random: (below: number) => number;
  private readonly invite = createInvite('https://app.example/sync.php');
  private readonly offline = new Set<FakeDevice>();
  private readonly cycles = new Set<Promise<void>>();
  private backup = this.server.backup();
  private calm = false;

  constructor(
    seed: number,
    private readonly options: Options,
  ) {
    this.random = randomFrom(seed);
    this.devices = Array.from(
      { length: options.devices },
      () => new FakeDevice(this.server, this.invite),
    );
    for (const device of this.devices) {
      device.fault = () => this.fault(device);
      device.beforeRequest = () => this.dawdle();
      const put = device.store.put.bind(device.store);
      device.store.put = (record) => {
        this.latest.set(record.id, record);
        put(record);
      };
    }
  }

  public async run(): Promise<void> {
    for (let step = 0; step < STEPS; step++) {
      await this.act(this.devices[this.random(this.devices.length)]);
      await this.dawdle();
    }
    this.calm = true;
    this.offline.clear();
    await Promise.all(this.cycles);
    for (let round = 0; round < 3; round++) {
      for (const device of this.devices) {
        await device.sync();
      }
    }
  }

  private async act(device: FakeDevice): Promise<void> {
    const action = this.random(20);
    if (action < 3) {
      const id = newId();
      device.store.put(expense(id, this.split()));
    } else if (action < 9) {
      this.edit(device);
    } else if (action < 11) {
      if (!this.offline.delete(device)) {
        this.offline.add(device);
      }
    } else if (action === 11) {
      device.restart();
    } else if (action === 12 && this.options.restores) {
      const choice = this.random(3);
      if (choice === 0) {
        const rows = [...this.server.rows(this.invite.space).keys()];
        if (rows.length) {
          const damaged = encodeBase64Url(new Uint8Array(40));
          const id = rows[this.random(rows.length)];
          this.server.put(this.invite.space, id, damaged);
          this.damaged++;
        }
      } else if (choice === 1) {
        this.backup = this.server.backup();
      } else {
        this.server.restore(this.backup);
        this.restored++;
      }
    } else {
      // Not awaited: edits and other phones come in between.
      const cycle = device.sync().finally(() => this.cycles.delete(cycle));
      this.cycles.add(cycle);
    }
  }

  private edit(device: FakeDevice): void {
    const choice = device.store
      .all()
      .filter(
        (record) =>
          !this.options.knowing ||
          sameValue(record, this.latest.get(record.id)),
      );
    if (!choice.length) {
      return;
    }
    const { id, deleted } = choice[this.random(choice.length)];
    const kind = this.random(8);
    if (deleted) {
      // Undone: the whole record comes back.
      device.store.put(expense(id, this.split()));
    } else if (kind === 0) {
      this.deleted.add(id);
      // Told apart by `at`: a phone with an earlier one is not up to date.
      const at = this.deletions++;
      const kind = 'expense';
      device.store.put({ id, kind, format: 1, deleted: true, at });
    } else if (kind < 5) {
      device.store.edit(id, this.split());
    } else {
      device.store.edit(id, { note: `note ${this.random(1_000)}` });
    }
  }

  private split(): Record<string, unknown> {
    const amount = 1 + this.random(10_000);
    const ada = this.random(amount + 1);
    const payer = this.random(2) ? 'ada' : 'ben';
    const money = { amount, shares: { ada, ben: amount - ada }, payer };
    this.money.add(moneyOf(money));
    return money;
  }

  private fault(device: FakeDevice): Fault {
    if (this.calm) {
      return null;
    }
    if (this.offline.has(device)) {
      return 'offline';
    }
    if (this.random(4)) {
      return null;
    }
    this.lostAnswers++;
    return 'answerLost';
  }

  private async dawdle(): Promise<void> {
    for (let turn = this.calm ? 0 : this.random(4); turn > 0; turn--) {
      await new Promise((resolve) => setTimeout(resolve));
    }
  }
}

function moneyOf({ amount, shares, payer }: Record<string, unknown>): string {
  const { ada, ben } = shares as Record<string, number>;
  return JSON.stringify([amount, ada, ben, payer]);
}

function check(simulation: Simulation): SyncRecord[] {
  const { devices, latest, deleted, money } = simulation;
  const records = devices[0].store.all();
  for (const { store, client } of devices) {
    expect(store.all()).toEqual(records);
    expect(client.status.state).toBe('synced');
    expect(client.status.waiting).toBe(0);
    expect(client.status.unreadable).toBe(0);
  }
  // None lost, none doubled.
  expect(records.map(({ id }) => id)).toEqual([...latest.keys()].sort());
  for (const record of records) {
    if (record.deleted) {
      expect(deleted.has(record.id)).toBe(true);
      continue;
    }
    const { ada, ben } = record['shares'] as Record<string, number>;
    expect(record['amount']).toBe(ada + ben);
    expect(money.has(moneyOf(record))).toBe(true);
  }
  return records;
}

describe('convergence', () => {
  for (const devices of [2, 3, 4]) {
    for (const restores of [false, true]) {
      const name = `${devices} phones ${restores ? 'and a failing server' : ''}`;
      it(`ends the same on ${name}`, async () => {
        let [lostAnswers, restored] = [0, 0];
        for (let run = 0; run < RUNS / devices; run++) {
          const seed = devices * 1_000 + run;
          const options = { devices, restores, knowing: false };
          const simulation = new Simulation(seed, options);
          await simulation.run();
          check(simulation);
          lostAnswers += simulation.lostAnswers;
          restored += simulation.restored;
        }
        expect(lostAnswers > 0).toBe(true);
        expect(restored > 0).toBe(restores);
      }, 60_000);
    }
  }

  for (const restores of [false, true]) {
    const name = restores ? ', nor do a restore or damage' : '';
    it(`never undoes an edit that knew the latest state${name}`, async () => {
      let damaged = 0;
      for (let run = 0; run < RUNS / 2; run++) {
        const options = { devices: 3, restores, knowing: true };
        const simulation = new Simulation(9_000 + run, options);
        await simulation.run();
        for (const record of check(simulation)) {
          const latest = simulation.latest.get(record.id);
          // Which of two deletions is left doesn't matter.
          if (!record.deleted || !latest?.deleted) {
            expect(record).toEqual(latest!);
          }
        }
        damaged += simulation.damaged;
      }
      expect(damaged > 0).toBe(restores);
    }, 60_000);
  }
});

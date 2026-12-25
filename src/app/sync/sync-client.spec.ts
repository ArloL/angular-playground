import { encodeBase64Url } from './base64url';
import { PushWrite } from './http-transport';
import { createInvite } from './invite';
import { SpaceKeys } from './space-keys';
import { expense, FakeDevice, newId } from './testing/fake-device';
import { FakeServer } from './testing/fake-server';

const invite = createInvite('https://app.example/sync.php');
const id = newId();

async function pair() {
  const server = new FakeServer();
  const a = new FakeDevice(server, invite);
  const b = new FakeDevice(server, invite);
  a.store.put(expense(id));
  await a.sync();
  await b.sync();
  return { server, a, b };
}

async function putSealed(server: FakeServer, record: string, text: string) {
  const keys = await SpaceKeys.derive(invite.space, invite.secret);
  const blob = await keys.seal(record, text);
  server.put(invite.space, record, encodeBase64Url(blob));
}

function writesOf(device: FakeDevice): PushWrite[][] {
  return device.requests
    .filter(({ method }) => method === 'POST')
    .map(({ body }) => JSON.parse(body ?? '').writes);
}

describe('SyncClient', () => {
  it('brings a record to the other phone, and its deletion back', async () => {
    const { a, b } = await pair();
    expect(b.store.all()).toEqual([expense(id)]);
    expect(b.client.status).toEqual({
      state: 'synced',
      syncedAt: 60_000,
      waiting: 0,
      unsendable: 0,
      held: 0,
      unreadable: 0,
    });
    b.store.delete(id);
    await b.sync();
    await a.sync();
    expect(a.store.get(id)?.deleted).toBe(true);
  });

  it('merges edits made on both sides', async () => {
    const { a, b } = await pair();
    a.store.edit(id, { note: 'tea' });
    b.store.edit(id, { category: 'home' });
    await a.sync();
    await b.sync();
    await a.sync();
    const merged = expense(id, { note: 'tea', category: 'home' });
    expect(a.store.all()).toEqual([merged]);
    expect(b.store.all()).toEqual([merged]);
  });

  it('merges a refusal and pushes again in the same cycle', async () => {
    const { a, b } = await pair();
    a.store.edit(id, { note: 'tea' });
    b.store.edit(id, { category: 'home' });
    let raced = false;
    a.beforeRequest = async (method) => {
      if (method === 'POST' && !raced) {
        raced = true;
        await b.sync();
      }
    };
    await a.sync();
    expect(a.client.status.state).toBe('synced');
    await b.sync();
    expect(b.store.get(id)).toEqual(
      expense(id, { note: 'tea', category: 'home' }),
    );
  });

  it('gives way after three refusals in a row', async () => {
    const { a, b } = await pair();
    a.store.edit(id, { note: 'tea' });
    let count = 0;
    a.beforeRequest = async (method) => {
      if (method === 'POST') {
        b.store.edit(id, { category: `c${count++}` });
        await b.sync();
      }
    };
    await a.sync();
    expect(count).toBe(3);
    expect(a.client.status.state).toBe('unreachable');
    expect(a.client.status.waiting).toBe(1);
    a.beforeRequest = async () => undefined;
    await a.sync();
    expect(a.store.get(id)).toEqual(
      expense(id, { note: 'tea', category: 'c2' }),
    );
  });

  it('backs off after a failure, and counts what waits', async () => {
    const { a } = await pair();
    a.fault = () => 'offline';
    await a.sync();
    expect(a.client.status.state).toBe('unreachable');
    const before = a.requests.length;
    a.fault = () => null;
    a.store.edit(id, { note: 'tea' });
    a.time += 7_400;
    await a.client.sync();
    expect(a.requests.length).toBe(before);
    expect(a.client.status.state).toBe('unreachable');
    expect(a.client.status.waiting).toBe(1);
    a.time += 100;
    await a.client.sync();
    expect(a.client.status.state).toBe('synced');
    expect(a.client.status.waiting).toBe(0);
  });

  it('keeps an edit made after a push whose answer was lost', async () => {
    const { server, a, b } = await pair();
    a.store.edit(id, { note: 'one' });
    let posted = false;
    a.beforeRequest = async (method) => {
      posted = method === 'POST';
    };
    a.fault = () => (posted ? 'answerLost' : null);
    await a.sync();
    expect(server.rows(invite.space).get(id)?.version).toBe(2);
    expect(a.client.status.state).toBe('unreachable');
    a.fault = () => null;
    a.restart();
    a.store.edit(id, { note: 'two' });
    // builds on the push that a doesn't know arrived
    await b.sync();
    b.store.edit(id, { category: 'home' });
    await b.sync();
    await a.sync();
    await b.sync();
    expect(b.store.all()).toEqual([
      expense(id, { note: 'two', category: 'home' }),
    ]);
    expect(a.store.all()).toEqual(b.store.all());
  });

  it('keeps an edit made while a push is under way', async () => {
    const { a, b } = await pair();
    a.store.edit(id, { note: 'one' });
    a.beforeRequest = async (method) => {
      if (method === 'POST' && a.store.get(id)?.['note'] === 'one') {
        a.store.edit(id, { note: 'two' });
      }
    };
    await a.sync();
    await b.sync();
    expect(b.store.get(id)?.['note']).toBe('two');
  });

  it('lets a deletion or a value set back stand after a lost answer', async () => {
    for (const { entered, undo } of [
      { entered: false, undo: 'delete' },
      { entered: true, undo: 'delete' },
      { entered: true, undo: 'back' },
    ]) {
      const { a, b } = await pair();
      const record = entered ? id : newId();
      a.store.put(expense(record, { note: 'tea' }));
      let posted = false;
      a.beforeRequest = async (method) => {
        posted = method === 'POST';
      };
      a.fault = () => (posted ? 'answerLost' : null);
      await a.sync();
      a.fault = () => null;
      await b.sync();
      expect(b.store.get(record)?.['note']).toBe('tea');
      if (undo === 'delete') {
        b.store.delete(record);
      } else {
        b.store.edit(record, { note: '' });
      }
      await b.sync();
      await a.sync();
      await b.sync();
      expect(a.store.get(record)).toEqual(
        undo === 'delete'
          ? { id: record, kind: 'expense', format: 1, deleted: true }
          : expense(record),
      );
      expect(b.store.all()).toEqual(a.store.all());
    }
  });

  it('pushes a value set back after a lost answer', async () => {
    const { server, a, b } = await pair();
    const backup = server.backup();
    a.store.edit(id, { note: 'tea' });
    let posted = false;
    a.beforeRequest = async (method) => {
      posted = method === 'POST';
    };
    a.fault = () => (posted ? 'answerLost' : null);
    await a.sync();
    a.fault = () => null;
    await b.sync();
    a.store.edit(id, { note: '' });
    // now a can't learn from the server that its push had arrived
    server.restore(backup);
    await a.sync();
    await b.sync();
    await a.sync();
    expect(b.store.all()).toEqual([expense(id)]);
    expect(a.store.all()).toEqual(b.store.all());
  });

  it('stops when the token is refused, and asks again slowly', async () => {
    const { server } = await pair();
    let refusing = true;
    const fetch: typeof server.fetch = async (...request) =>
      refusing ? new Response(null, { status: 401 }) : server.fetch(...request);
    const device = new FakeDevice({ fetch }, invite);
    device.store.put(expense(newId()));
    await device.sync();
    refusing = false;
    for (let polls = 0; polls < 11; polls++) {
      device.time += 5_000;
      await device.client.sync();
      expect(device.client.status.state).toBe('notInSpace');
      expect(device.client.status.waiting).toBe(1);
    }
    expect(device.requests.length).toBe(1);
    device.time += 5_000;
    await device.client.sync();
    expect(device.client.status.state).toBe('synced');
    expect(device.client.status.waiting).toBe(0);
  });

  it('skips and counts what no phone here can read', async () => {
    const { server, a, b } = await pair();
    const [broken, later] = [newId(), newId()];
    server.put(invite.space, broken, encodeBase64Url(new Uint8Array(40)));
    a.store.put(expense(later));
    await a.sync();
    await b.sync();
    for (const { client } of [a, b]) {
      expect(client.status.state).toBe('synced');
      expect(client.status.unreadable).toBe(1);
      expect(client.status.waiting).toBe(0);
    }
    expect(b.store.get(later)).toEqual(expense(later));
    // readable again
    await putSealed(server, broken, JSON.stringify(expense(broken)));
    await a.sync();
    expect(a.client.status.unreadable).toBe(0);
    expect(a.store.get(broken)).toEqual(expense(broken));
  });

  it('repairs a damaged record without undoing a newer edit', async () => {
    const { server, a, b } = await pair();
    b.store.edit(id, { note: 'tea' });
    await b.sync();
    // a, which has only the older state, comes first
    server.put(invite.space, id, encodeBase64Url(new Uint8Array(40)));
    await a.sync();
    expect(a.client.status.unreadable).toBe(0);
    await b.sync();
    await a.sync();
    for (const { store, client } of [a, b]) {
      expect(store.all()).toEqual([expense(id, { note: 'tea' })]);
      expect(client.status.unreadable).toBe(0);
      expect(client.status.waiting).toBe(0);
    }
  });

  it('comes to rest after the server lost states twice', async () => {
    const { server, a, b } = await pair();
    const damage = () =>
      server.put(invite.space, id, encodeBase64Url(new Uint8Array(40)));
    a.store.edit(id, { shares: { ada: 100, ben: 100 } });
    b.store.edit(id, { shares: { ada: 400, ben: 400 } });
    await a.sync();
    damage();
    await b.sync();
    await a.sync();
    b.store.edit(id, { shares: { ada: 900, ben: 900 } });
    await b.sync();
    damage();
    for (const device of [a, b, a, b, a, b]) {
      await device.sync();
    }
    const pushes = [writesOf(a).length, writesOf(b).length];
    for (const device of [a, b, a, b]) {
      await device.sync();
    }
    expect([writesOf(a).length, writesOf(b).length]).toEqual(pushes);
    expect(a.store.all()).toEqual(b.store.all());
    expect(a.store.get(id)?.['shares']).toEqual({ ada: 900, ben: 900 });
  });

  it('keeps a newer format unapplied until it can read it', async () => {
    const { server, a } = await pair();
    await putSealed(server, id, JSON.stringify({ format: 2, sum: 5 }));
    a.store.edit(id, { note: 'tea' });
    await a.sync();
    await a.sync();
    expect(a.store.get(id)).toEqual(expense(id, { note: 'tea' }));
    expect(a.client.status.held).toBe(1);
    expect(a.client.status.waiting).toBe(1);
    expect(writesOf(a).length).toBe(1);

    // As the updated app finds it.
    const { journal } = a.store;
    const keys = await SpaceKeys.derive(invite.space, invite.secret);
    const text = JSON.stringify(expense(id, { category: 'home' }));
    const blob = encodeBase64Url(await keys.seal(id, text));
    a.store.journal = {
      ...journal!,
      held: { [id]: { version: 2, format: 1, blob } },
    };
    await a.sync();
    expect(a.client.status.held).toBe(0);
    expect(a.store.get(id)).toEqual(
      expense(id, { note: 'tea', category: 'home' }),
    );
  });

  it('keeps back what the server or JSON would not carry', async () => {
    const { a, b } = await pair();
    const fine = newId();
    a.beforeRequest = async () => {
      if (a.requests.length > 20) {
        a.client.stop();
      }
    };
    a.store.put(expense(newId(), { shares: { ada: NaN, ben: 1 } }));
    a.store.put(expense(newId(), { amount: 5n }));
    a.store.put(expense(newId(), { note: 'x'.repeat(70_000) }));
    a.store.put(expense('not an id'));
    a.store.put(expense(fine));
    await a.sync();
    expect(a.client.status.state).toBe('synced');
    expect(a.client.status.unsendable).toBe(4);
    expect(a.client.status.waiting).toBe(4);
    await b.sync();
    expect(b.store.get(fine)).toEqual(expense(fine));
  });

  it('pulls and pushes many records in parts', async () => {
    const { a, b } = await pair();
    for (let count = 0; count < 1_100; count++) {
      a.store.put(expense(newId()));
    }
    for (let count = 0; count < 20; count++) {
      a.store.put(expense(newId(), { note: 'x'.repeat(60_000) }));
    }
    await a.sync();
    await b.sync();
    expect(a.client.status.state).toBe('synced');
    expect(b.store.all()).toEqual(a.store.all());
    for (const { body } of a.requests) {
      expect((body?.length ?? 0) < 1_000_000).toBe(true);
    }
  });

  it('refills a restored server with what the backup lacked', async () => {
    const { server, a, b } = await pair();
    const backup = server.backup();
    const [fromA, fromB] = [newId(), newId()];
    a.store.edit(id, { note: 'tea' });
    a.store.put(expense(fromA));
    await a.sync();
    b.store.put(expense(fromB));
    await b.sync();
    server.restore(backup);
    b.store.edit(id, { category: 'home' });
    await b.sync();
    await a.sync();
    await b.sync();
    expect(b.store.all().length).toBe(3);
    expect(b.store.get(id)).toEqual(
      expense(id, { note: 'tea', category: 'home' }),
    );
    expect(a.store.all()).toEqual(b.store.all());
  });

  it('refills a server that lost the space', async () => {
    const { server, a, b } = await pair();
    server.restore(new Map());
    b.store.edit(id, { note: 'tea' });
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.store.all()).toEqual([expense(id, { note: 'tea' })]);
    expect(server.rows(invite.space).size).toBe(1);
  });

  it('notices a restore between pull and push', async () => {
    const { server, a, b } = await pair();
    const backup = server.backup();
    b.store.edit(id, { note: 'tea' });
    await b.sync();
    a.store.edit(id, { category: 'home' });
    let restored = false;
    a.beforeRequest = async (method) => {
      if (method === 'POST' && !restored) {
        restored = true;
        server.restore(backup);
        // gives the record the version that a's push builds on
        b.store.edit(id, { note: 'milk' });
        await b.sync();
      }
    };
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.client.status.state).toBe('synced');
    expect(a.store.all()).toEqual([
      expense(id, { note: 'milk', category: 'home' }),
    ]);
    expect(b.store.all()).toEqual(a.store.all());
  });

  it('takes a login page for an unreachable server', async () => {
    for (const body of ['<html>', 'null', '{}', '{"records":[{}]}']) {
      const fetch = async () => new Response(body, { status: 200 });
      const device = new FakeDevice({ fetch }, invite);
      await device.sync();
      expect(device.client.status.state).toBe('unreachable');
      expect(device.store.journal).toBe(null);
    }
  });

  it('runs one more cycle for calls during a cycle', async () => {
    const { a } = await pair();
    const before = a.requests.length;
    await Promise.all([a.sync(), a.sync(), a.sync()]);
    expect(a.requests.length).toBe(before + 2);
  });

  it('changes nothing once stopped', async () => {
    const { a, b } = await pair();
    a.store.edit(id, { note: 'tea' });
    await a.sync();
    b.beforeRequest = async () => b.client.stop();
    await b.sync();
    expect(b.store.all()).toEqual([expense(id)]);
  });

  it('leaves a store alone that belongs to another space', async () => {
    const { server, a } = await pair();
    const other = new FakeDevice(server, createInvite(invite.server));
    other.store.journal = a.store.journal;
    await other.sync();
    expect(other.client.status.state).toBe('notInSpace');
    expect(other.requests.length).toBe(0);
  });

  it('reports a broken store and goes on once it works', async () => {
    const { a } = await pair();
    const error = console.error;
    console.error = () => undefined;
    a.store.broken = true;
    await a.sync();
    console.error = error;
    expect(a.client.status.state).toBe('failed');
    a.store.broken = false;
    await a.sync();
    expect(a.client.status.state).toBe('synced');
  });
});

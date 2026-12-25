import { encodeBase64Url, randomBytes } from '../base64url';
import { Invite } from '../invite';
import { SyncClient } from '../sync-client';
import { SyncJournal } from '../sync-journal';
import { SyncRecord } from '../sync-record';
import { SyncState, SyncStep, SyncStore } from '../sync-store';
import { FakeServer } from './fake-server';

/** Hands out copies only, as IndexedDB does. */
export class MemoryStore implements SyncStore {
  public journal: SyncJournal | null = null;
  public broken = false;
  private records = new Map<string, SyncRecord>();

  public async transact<T>(
    step: (state: SyncState) => SyncStep<T>,
  ): Promise<T> {
    await Promise.resolve();
    if (this.broken) {
      throw new Error('storage is broken');
    }
    const { records, journal } = this;
    const { result, ...changes } = step(structuredClone({ records, journal }));
    for (const record of structuredClone(changes.records ?? [])) {
      this.records.set(record.id, record);
    }
    this.journal = structuredClone(changes.journal) ?? this.journal;
    return result;
  }

  public get(id: string): SyncRecord | undefined {
    return this.records.get(id);
  }

  public all(): SyncRecord[] {
    return [...this.records.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  public put(record: SyncRecord): void {
    this.records.set(record.id, record);
  }

  /** Changes the given fields only, as the app does. */
  public edit(id: string, fields: Record<string, unknown>): void {
    const record = this.records.get(id);
    if (!record) {
      throw new Error('no such record');
    }
    this.put({ ...record, ...fields });
  }

  public delete(id: string): void {
    this.put({ id, kind: 'expense', format: 1, deleted: true });
  }
}

export type Fault = 'offline' | 'answerLost' | null;

/** A phone with its store, its client and a network that can fail. */
export class FakeDevice {
  public readonly store = new MemoryStore();
  public readonly requests: { method: string; body?: string }[] = [];
  public client: SyncClient;
  /** What happens to the next request, and to those after it. */
  public fault: () => Fault = () => null;
  /** Runs before a request reaches the server. */
  public beforeRequest: (method: string) => Promise<void> = async () =>
    undefined;
  public time = 0;

  constructor(
    private readonly server: Pick<FakeServer, 'fetch'>,
    private readonly invite: Invite,
  ) {
    this.client = this.connect();
  }

  /** The app is ended and opened again; only the store is left. */
  public restart(): void {
    this.client.stop();
    this.client = this.connect();
  }

  /** A cycle that waits for no retry. */
  public async sync(): Promise<void> {
    this.time += 60_000;
    await this.client.sync();
  }

  private connect(): SyncClient {
    return new SyncClient(this.store, this.invite, {
      now: () => this.time,
      elapsed: () => this.time,
      fetch: async (input, init) => {
        const method = init?.method ?? 'GET';
        this.requests.push({ method, body: init?.body?.toString() });
        await this.beforeRequest(method);
        const fault = this.fault();
        if (fault === 'offline') {
          throw new TypeError('offline');
        }
        const response = await this.server.fetch(input, init);
        if (fault === 'answerLost') {
          throw new TypeError('connection lost');
        }
        return response;
      },
    });
  }
}

export function newId(): string {
  return encodeBase64Url(randomBytes(16));
}

export function expense(
  id: string,
  fields: Record<string, unknown> = {},
): SyncRecord {
  return {
    id,
    kind: 'expense',
    format: 1,
    amount: 1000,
    shares: { ada: 500, ben: 500 },
    payer: 'ada',
    category: 'food',
    note: '',
    date: '2026-01-31',
    ...fields,
  };
}

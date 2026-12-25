import {
  Bytes,
  decodeBase64Url,
  encodeBase64Url,
  isBase64UrlOf,
} from './base64url';
import {
  HttpTransport,
  PAGE_SIZE,
  PushWrite,
  SealedRecord,
  TransportError,
} from './http-transport';
import { Invite } from './invite';
import { SpaceKeys } from './space-keys';
import {
  absorb,
  emptyJournal,
  OpenedRecord,
  PendingRecord,
  pendingRecords,
  SyncJournal,
  SyncSnapshot,
  withAccepted,
  withEpoch,
  withSent,
} from './sync-journal';
import {
  FORMAT,
  parseRecord,
  sameValue,
  serializeRecord,
  SyncRecord,
} from './sync-record';
import { SyncStep, SyncStore } from './sync-store';

/** The server's limit for a sealed record. */
const MAX_BLOB = 65_536;
/** Below the server's limit of 1 MB for a request. */
const MAX_REQUEST = 900_000;
/** Rounds in a row that the server refuses entirely before giving way. */
const MAX_REFUSALS = 3;

/** A refused token may be the server's mistake, but is not worth haste. */
const EXPELLED_MS = 60_000;

/** A failed cycle is retried no sooner than this after it began ... */
const RETRY_MS = 7_500;
/** ... and this after it failed, as a large push may be long in failing. */
const PAUSE_MS = 2_500;

export interface SyncStatus {
  readonly state:
    | 'idle'
    | 'synced'
    | 'offline'
    | 'unreachable'
    /**
     * The server refuses the token, or the store joined another space. Asked
     * again once a minute.
     */
    | 'notInSpace'
    /** Something here broke, most likely the store. */
    | 'failed';
  /** When it last synced, in milliseconds since 1970. */
  readonly syncedAt: number | null;
  /** Records with changes the server doesn't have. */
  readonly waiting: number;
  /** Of these, too long, with a bad id, or with values JSON can't carry. */
  readonly unsendable: number;
  /** Records only a newer version of the app can read. */
  readonly held: number;
  /** Records damaged on the server that this device can't replace. */
  readonly unreadable: number;
}

export interface SyncClientOptions {
  readonly fetch?: typeof fetch;
  readonly onStatus?: (status: SyncStatus) => void;
  /** Wall clock, for `syncedAt`. */
  readonly now?: () => number;
  /** Clock that is never set back, for the retries. */
  readonly elapsed?: () => number;
}

interface Outgoing {
  readonly writes: PushWrite[];
  readonly pushed: ReadonlyMap<string, PendingRecord>;
  readonly epoch: string | null;
}

class StoppedError extends Error {}

/** Keeps the records of a store and of a space on the server the same. */
export class SyncClient {
  private readonly abort = new AbortController();
  private readonly now: () => number;
  private readonly elapsed: () => number;
  private readonly onStatus: (status: SyncStatus) => void;
  private readonly fetch?: typeof fetch;

  private connection: { keys: SpaceKeys; transport: HttpTransport } | null =
    null;
  private running: Promise<void> | null = null;
  private again = false;
  private retryAt = 0;
  private unsendable = 0;
  private lastStatus: SyncStatus = {
    state: 'idle',
    syncedAt: null,
    waiting: 0,
    unsendable: 0,
    held: 0,
    unreadable: 0,
  };

  constructor(
    private readonly store: SyncStore,
    private readonly invite: Invite,
    options: SyncClientOptions = {},
  ) {
    this.fetch = options.fetch;
    this.now = options.now ?? (() => Date.now());
    this.elapsed = options.elapsed ?? (() => performance.now());
    this.onStatus = options.onStatus ?? (() => undefined);
  }

  public get status(): SyncStatus {
    return this.lastStatus;
  }

  /**
   * One cycle; never rejects, see `status`. A call during a cycle makes another
   * follow. While backing off, it only counts what is waiting.
   */
  public sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.cycles().finally(() => (this.running = null));
    return this.running;
  }

  /** For good; a request under way is aborted and changes nothing here. */
  public stop(): void {
    this.abort.abort();
  }

  private async cycles(): Promise<void> {
    do {
      this.again = false;
      await this.cycle();
    } while (this.again && !this.abort.signal.aborted);
  }

  private async cycle(): Promise<void> {
    const started = this.elapsed();
    if (started < this.retryAt) {
      return this.report(this.lastStatus.state);
    }
    try {
      this.connection ??= await this.connect();
      await this.retryHeld();
      await this.pull();
      await this.push();
      this.retryAt = 0;
      await this.report('synced');
    } catch (error) {
      if (error instanceof StoppedError || this.abort.signal.aborted) {
        return;
      }
      const reason = error instanceof TransportError ? error.reason : null;
      if (reason === null) {
        console.error(error);
      }
      this.retryAt = Math.max(
        started + (reason === 'unauthorized' ? EXPELLED_MS : RETRY_MS),
        this.elapsed() + PAUSE_MS,
      );
      await this.report(
        reason === 'unauthorized' ? 'notInSpace' : (reason ?? 'failed'),
      );
    }
  }

  private async connect() {
    const keys = await SpaceKeys.derive(this.invite.space, this.invite.secret);
    const transport = new HttpTransport(
      this.invite,
      keys.token,
      this.abort.signal,
      this.fetch,
    );
    return { keys, transport };
  }

  /** Records held back by an older version of the app. */
  private async retryHeld(): Promise<void> {
    const held = await this.transact(({ journal }) => ({
      result: Object.entries(journal.held)
        .filter(([, { format }]) => format <= FORMAT)
        .map(([id, sealed]) => ({ id, ...sealed })),
    }));
    if (!held.length) {
      return;
    }
    const opened = await this.open(held);
    await this.transact((state) => {
      const { journal, changed } = absorb(state, opened);
      return { journal, records: changed, result: undefined };
    });
  }

  private async pull(): Promise<void> {
    for (let done = false; !done;) {
      const since = await this.transact(({ journal }) => ({
        result: journal.cursor,
      }));
      const page = await this.connected().transport.pull(since);
      const full = page.records.length >= PAGE_SIZE;
      if (full && page.cursor <= since) {
        throw new TransportError('unreachable');
      }
      const opened = await this.open(page.records);
      done = await this.transact((state) => {
        const { journal } = withEpoch(state.journal, page.epoch);
        // The server was restored, or another tab found that it was: start over.
        if (journal.cursor < since) {
          return { journal, result: false };
        }
        const taken = absorb({ ...state, journal }, opened);
        const cursor = Math.max(journal.cursor, page.cursor);
        return {
          // Most polls bring nothing, and then nothing needs storing.
          ...(opened.length || journal !== state.journal
            ? { journal: { ...taken.journal, cursor }, records: taken.changed }
            : {}),
          result: !full,
        };
      });
    }
  }

  private async push(): Promise<void> {
    let refusals = 0;
    for (;;) {
      const { writes, pushed, epoch } = await this.outgoing();
      if (!writes.length) {
        return;
      }
      const { transport } = this.connected();
      const answer = await transport.push(writes, epoch);
      const refused = await this.open(answer.refused);
      const restored = await this.transact((state) => {
        const next = withEpoch(state.journal, answer.epoch);
        if (next.restored) {
          return { journal: next.journal, result: true };
        }
        let journal = next.journal;
        for (const { id, version } of answer.accepted) {
          const taken = pushed.get(id);
          journal = taken ? withAccepted(journal, taken, version) : journal;
        }
        const taken = absorb({ ...state, journal }, refused);
        return {
          journal: taken.journal,
          records: taken.changed,
          result: false,
        };
      });
      if (restored) {
        await this.pull();
        continue;
      }
      const progress = answer.accepted.some(({ id }) => pushed.has(id));
      refusals = progress ? 0 : refusals + 1;
      if (refusals === MAX_REFUSALS) {
        throw new TransportError('unreachable');
      }
    }
  }

  /** The next records to push, noted as sent. */
  private async outgoing(): Promise<Outgoing> {
    const { pending, epoch } = await this.transact((state) => ({
      result: {
        epoch: state.journal.epoch,
        pending: pendingRecords(state).filter(
          // The server has something newer that can't be merged here.
          ({ record }) => !Object.hasOwn(state.journal.held, record.id),
        ),
      },
    }));
    const writes: PushWrite[] = [];
    const pushed = new Map<string, PendingRecord>();
    let size = 0;
    this.unsendable = 0;
    for (const item of pending) {
      const { record, version } = item;
      const sealed = await this.seal(item);
      if (!sealed) {
        this.unsendable++;
        continue;
      }
      const blob = encodeBase64Url(sealed);
      size += blob.length + 100;
      if (size > MAX_REQUEST || writes.length === PAGE_SIZE) {
        break;
      }
      writes.push({ id: record.id, base: version, blob });
      pushed.set(record.id, item);
    }
    if (writes.length) {
      await this.transact(({ journal }) => ({
        journal: withSent(journal, [...pushed.values()]),
        result: undefined,
      }));
    }
    return { writes, pushed, epoch };
  }

  /** Null if the server would refuse the whole request because of it. */
  private async seal({ record, marks }: PendingRecord): Promise<Bytes | null> {
    const text = this.write(record, marks);
    if (text === null || !isBase64UrlOf(16, record.id)) {
      return null;
    }
    const sealed = await this.connected().keys.seal(record.id, text);
    return sealed.length > MAX_BLOB ? null : sealed;
  }

  /** Null if it would arrive as another record: JSON makes a NaN null. */
  private write(record: SyncRecord, marks: readonly string[]): string | null {
    try {
      const text = serializeRecord(record, marks);
      const read = parseRecord(record.id, text);
      return read.type === 'record' && sameValue(read.record, record)
        ? text
        : null;
    } catch {
      return null;
    }
  }

  private open(records: readonly SealedRecord[]): Promise<OpenedRecord[]> {
    const { keys } = this.connected();
    return Promise.all(
      records.map(async ({ id, version, blob }) => {
        const meta = { id, version };
        try {
          const text = await keys.open(id, decodeBase64Url(blob)!);
          return { ...meta, blob, ...parseRecord(id, text) };
        } catch {
          return { ...meta, type: 'unreadable' as const };
        }
      }),
    );
  }

  private async report(state: SyncStatus['state']): Promise<void> {
    const { unsendable } = this;
    let { waiting, held, unreadable } = this.lastStatus;
    try {
      ({ waiting, held, unreadable } = await this.transact((snapshot) => ({
        result: {
          waiting: pendingRecords(snapshot).length,
          held: Object.keys(snapshot.journal.held).length,
          unreadable: Object.keys(snapshot.journal.unreadable).length,
        },
      })));
    } catch (error) {
      if (error instanceof StoppedError) {
        return;
      }
      state = state === 'notInSpace' ? state : 'failed';
    }
    const syncedAt = state === 'synced' ? this.now() : this.lastStatus.syncedAt;
    this.lastStatus = {
      state,
      syncedAt,
      waiting,
      unsendable,
      held,
      unreadable,
    };
    this.onStatus(this.lastStatus);
  }

  private connected() {
    if (!this.connection) {
      throw new Error('not connected');
    }
    return this.connection;
  }

  private transact<T>(step: (state: SyncSnapshot) => SyncStep<T>): Promise<T> {
    return this.store.transact(({ records, journal }) => {
      if (this.abort.signal.aborted) {
        throw new StoppedError();
      }
      if (journal && journal.space !== this.invite.space) {
        throw new TransportError('unauthorized');
      }
      const known: SyncJournal = journal ?? emptyJournal(this.invite.space);
      return step({ records, journal: known });
    });
  }
}

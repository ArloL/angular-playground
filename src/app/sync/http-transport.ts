import { Invite, isAllowedServer } from './invite';

/** How many records the server returns at most. */
export const PAGE_SIZE = 500;

/** A record as the server keeps it. */
export interface SealedRecord {
  readonly id: string;
  readonly version: number;
  readonly blob: string;
}

export interface PullAnswer {
  readonly records: readonly SealedRecord[];
  readonly cursor: number;
  /** Changes when the server is restored; null if it lacks the space. */
  readonly epoch: string | null;
}

export interface PushWrite {
  readonly id: string;
  /** The version this write builds on; 0 for a new record. */
  readonly base: number;
  readonly blob: string;
}

export interface PushAnswer {
  readonly accepted: readonly { id: string; version: number }[];
  /** As the server has them: somebody else was faster. */
  readonly refused: readonly SealedRecord[];
  readonly epoch: string | null;
}

export class TransportError extends Error {
  public override readonly name = 'TransportError';

  constructor(
    public readonly reason: 'offline' | 'unreachable' | 'unauthorized',
  ) {
    super(reason);
  }
}

/** A dead connection is given up on after this, plus 1 ms per 20 bytes sent. */
const ANSWER_MS = 5_000;
const BODY_MS = 15_000;

/** The two requests of server/sync.php. */
export class HttpTransport {
  constructor(
    private readonly invite: Invite,
    private readonly token: string,
    private readonly signal: AbortSignal,
    private readonly send: typeof fetch = (...request) => fetch(...request),
  ) {
    if (!isAllowedServer(invite.server)) {
      throw new Error('the server must use https');
    }
  }

  public async pull(since: number): Promise<PullAnswer> {
    const answer = await this.request({ since: String(since) });
    if (!isPullAnswer(answer)) {
      throw new TransportError('unreachable');
    }
    return answer;
  }

  /** With an `epoch`, the server writes nothing if it has another by now. */
  public async push(
    writes: readonly PushWrite[],
    epoch: string | null,
  ): Promise<PushAnswer> {
    const body = JSON.stringify(
      epoch === null ? { writes } : { writes, epoch },
    );
    const answer = await this.request({}, body);
    if (!isPushAnswer(answer)) {
      throw new TransportError('unreachable');
    }
    return answer;
  }

  private async request(
    query: Record<string, string>,
    body?: string,
  ): Promise<unknown> {
    const url = new URL(this.invite.server);
    url.searchParams.set('space', this.invite.space);
    for (const [name, value] of Object.entries(query)) {
      url.searchParams.set(name, value);
    }
    // Angular's service worker stores the app only once it has had no request
    // for 5 s, and syncing asks more often than that.
    url.searchParams.set('ngsw-bypass', '');
    const abort = new AbortController();
    const cancel = () => abort.abort();
    if (this.signal.aborted) {
      cancel();
    }
    this.signal.addEventListener('abort', cancel);
    let timer = setTimeout(cancel, ANSWER_MS + (body?.length ?? 0) / 20);
    try {
      const response = await this.send(url.href, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body,
        cache: 'no-store',
        signal: abort.signal,
      });
      clearTimeout(timer);
      timer = setTimeout(cancel, BODY_MS);
      if (response.status === 401) {
        throw new TransportError('unauthorized');
      }
      if (!response.ok) {
        throw new TransportError('unreachable');
      }
      return await response.json();
    } catch (error) {
      if (error instanceof TransportError) {
        throw error;
      }
      throw new TransportError(
        globalThis.navigator?.onLine === false ? 'offline' : 'unreachable',
      );
    } finally {
      clearTimeout(timer);
      this.signal.removeEventListener('abort', cancel);
    }
  }
}

// A hotel's login page answers 200 too, so answers are checked.

function isPullAnswer(value: unknown): value is PullAnswer {
  const answer = value as PullAnswer | null;
  return (
    isListOf(answer?.records, isSealed) &&
    Number.isSafeInteger(answer?.cursor) &&
    isEpoch(answer?.epoch)
  );
}

function isPushAnswer(value: unknown): value is PushAnswer {
  const answer = value as PushAnswer | null;
  return (
    isListOf(answer?.accepted, isVersioned) &&
    isListOf(answer?.refused, isSealed) &&
    isEpoch(answer?.epoch)
  );
}

function isListOf(value: unknown, check: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(check);
}

function isVersioned(value: unknown): boolean {
  const record = value as SealedRecord | null;
  return typeof record?.id === 'string' && Number.isSafeInteger(record.version);
}

function isSealed(value: unknown): boolean {
  return isVersioned(value) && typeof (value as SealedRecord).blob === 'string';
}

function isEpoch(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

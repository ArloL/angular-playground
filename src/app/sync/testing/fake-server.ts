import {
  decodeBase64Url,
  encodeBase64Url,
  isBase64UrlOf,
  randomBytes,
} from '../base64url';
import { PAGE_SIZE, PushWrite, SealedRecord } from '../http-transport';

interface Row {
  readonly version: number;
  readonly blob: string;
  readonly epoch: string;
}

interface Space {
  readonly token: string;
  readonly epoch: string;
  readonly version: number;
  readonly rows: ReadonlyMap<string, Row>;
}

/** The protocol of server/sync.php, in memory, behind a `fetch`. */
export class FakeServer {
  private spaces: ReadonlyMap<string, Space> = new Map();

  public readonly fetch: typeof fetch = async (input, init) => {
    const { status, body } = this.answer(new URL(String(input)), init ?? {});
    return new Response(JSON.stringify(body ?? null), { status });
  };

  /** The database as a backup holds it. */
  public backup(): ReadonlyMap<string, Space> {
    return this.spaces;
  }

  /** Puts a backup back and gives every space a new epoch, as is documented. */
  public restore(backup: ReadonlyMap<string, Space>): void {
    this.spaces = new Map(
      [...backup].map(([id, space]) => [id, { ...space, epoch: newEpoch() }]),
    );
  }

  public rows(space: string): ReadonlyMap<string, Row> {
    return this.spaces.get(space)?.rows ?? new Map();
  }

  /** Writes past all checks, as another device or a fault would. */
  public put(space: string, id: string, blob: string): void {
    const found = this.spaces.get(space);
    if (!found) {
      throw new Error('no such space');
    }
    this.spaces = new Map(this.spaces).set(space, write(found, id, blob));
  }

  private answer(
    url: URL,
    { method, headers, body }: RequestInit,
  ): { status: number; body?: unknown } {
    const id = url.searchParams.get('space');
    if (!isBase64UrlOf(16, id)) {
      return { status: 400 };
    }
    const token = new Headers(headers)
      .get('Authorization')
      ?.replace(/^Bearer /, '');
    const space = this.spaces.get(id);
    if (!isBase64UrlOf(32, token)) {
      return { status: 401 };
    }
    const stranger = space !== undefined && space.token !== token;
    if (method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0);
      if (!Number.isSafeInteger(since) || since < 0) {
        return { status: 400 };
      }
      return stranger ? { status: 401 } : pull(space, since);
    }
    const text = String(body);
    if (text.length > 1_048_576) {
      return { status: 413 };
    }
    const { writes, epoch } = JSON.parse(text) as {
      writes: PushWrite[];
      epoch?: string;
    };
    const status = check(writes, epoch);
    if (status !== 200 || stranger) {
      return { status: status === 200 ? 401 : status };
    }
    if (epoch !== undefined && epoch !== space?.epoch) {
      const current = space?.epoch ?? null;
      return { status, body: { accepted: [], refused: [], epoch: current } };
    }
    return this.push(
      id,
      space ?? { token, epoch: newEpoch(), version: 0, rows: new Map() },
      writes,
    );
  }

  private push(id: string, space: Space, writes: PushWrite[]) {
    const accepted: { id: string; version: number }[] = [];
    const refused: SealedRecord[] = [];
    for (const { id: record, base, blob } of writes) {
      const row = space.rows.get(record);
      if (row && row.version !== base) {
        refused.push(sealed(record, row, space.epoch));
        continue;
      }
      space = write(space, record, blob);
      accepted.push({ id: record, version: space.version });
    }
    this.spaces = new Map(this.spaces).set(id, space);
    const { epoch } = space;
    return { status: 200, body: { accepted, refused, epoch } };
  }
}

function pull(space: Space | undefined, since: number) {
  const records = [...(space?.rows ?? [])]
    .filter(([, { version }]) => version > since)
    .sort(([, a], [, b]) => a.version - b.version)
    .slice(0, PAGE_SIZE)
    .map(([id, row]) => sealed(id, row, space?.epoch));
  const cursor = records.at(-1)?.version ?? since;
  return {
    status: 200,
    body: { records, cursor, epoch: space?.epoch ?? null },
  };
}

function check(writes: PushWrite[], epoch?: string): number {
  if (epoch !== undefined && !isBase64UrlOf(16, epoch)) {
    return 400;
  }
  for (const { id, base, blob } of writes) {
    const length = decodeBase64Url(blob)?.length ?? 0;
    const valid = Number.isSafeInteger(base) && base >= 0 && length >= 28;
    if (!isBase64UrlOf(16, id) || !valid) {
      return 400;
    }
    if (length > 65_536) {
      return 413;
    }
  }
  return 200;
}

function write(space: Space, id: string, blob: string): Space {
  const version = space.version + 1;
  const rows = new Map(space.rows).set(id, {
    version,
    blob,
    epoch: space.epoch,
  });
  return { ...space, version, rows };
}

function sealed(id: string, row: Row, epoch?: string): SealedRecord {
  const { version, blob } = row;
  return {
    id,
    version,
    blob,
    ...(row.epoch === epoch ? {} : { stale: true }),
  };
}

function newEpoch(): string {
  return encodeBase64Url(randomBytes(16));
}

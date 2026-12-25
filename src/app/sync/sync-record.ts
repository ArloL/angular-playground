/** The newest record format this app reads. */
export const FORMAT = 1;

/**
 * A record as it is merged and sent, or, with `deleted`, a tombstone. The app
 * keeps tombstones: a record that is merely missing is not a deletion.
 */
export interface SyncRecord {
  /** 128 random bits as base64url. */
  readonly id: string;
  readonly kind: string;
  readonly format: number;
  readonly deleted?: true;
  /** `marks` is taken: it is sync's own when a record travels. */
  readonly [field: string]: unknown;
}

export type ParsedRecord =
  | {
      readonly type: 'record';
      readonly record: SyncRecord;
      readonly marks: readonly string[];
    }
  | { readonly type: 'newer'; readonly format: number }
  | { readonly type: 'unreadable' };

/**
 * The id stays out: it travels beside the blob, which is bound to it. For
 * `marks` see JournalEntry.
 */
export function serializeRecord(
  record: SyncRecord,
  marks: readonly string[],
): string {
  return JSON.stringify({ ...record, id: undefined, marks });
}

export function parseRecord(id: string, text: string): ParsedRecord {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { type: 'unreadable' };
  }
  if (typeof value !== 'object' || value === null) {
    return { type: 'unreadable' };
  }
  const { kind, format } = value as Partial<SyncRecord>;
  if (typeof format !== 'number') {
    return { type: 'unreadable' };
  }
  if (format > FORMAT) {
    return { type: 'newer', format };
  }
  if (typeof kind !== 'string') {
    return { type: 'unreadable' };
  }
  const { marks, ...fields } = value as { marks?: unknown };
  return {
    type: 'record',
    record: { ...fields, id, kind, format },
    marks: Array.isArray(marks) ? marks : [],
  };
}

/** Deep equality as JSON sees it: key order and undefined fields don't count. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const left = new Map<string, unknown>(Object.entries(a));
  const right = new Map<string, unknown>(Object.entries(b));
  return [...new Set([...left.keys(), ...right.keys()])].every((key) =>
    sameValue(left.get(key), right.get(key)),
  );
}

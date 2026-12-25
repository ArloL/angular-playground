import { sameValue, SyncRecord } from './sync-record';

/**
 * Money merges as one field: an amount from one phone with shares from the
 * other would no longer add up.
 */
const MONEY: readonly string[] = ['amount', 'shares', 'payer', 'receiver'];

export interface MergeInput {
  /** What both sides started from; null if unknown. */
  readonly base: SyncRecord | null;
  readonly local: SyncRecord;
  readonly incoming: SyncRecord;
}

/**
 * Three-way, field by field: the side that changed a field wins, `incoming` if
 * both did. An edit wins against a deletion, so that nothing entered is lost
 * silently; whoever still wants the record gone can delete it again.
 */
export function mergeRecord(input: MergeInput): SyncRecord {
  const { base, local, incoming } = input;
  const groups = groupFields(input);
  const changed = (record: SyncRecord, group: string[]) =>
    !sameFields(record, base, group);
  if (local.deleted && incoming.deleted) {
    return incoming;
  }
  if (incoming.deleted) {
    return groups.some((group) => changed(local, group)) ? local : incoming;
  }
  if (local.deleted) {
    return groups.some((group) => changed(incoming, group)) ? incoming : local;
  }
  const merged = groups.flatMap((group) => {
    const winner =
      changed(local, group) && !changed(incoming, group) ? local : incoming;
    return group
      .filter((field) => winner[field] !== undefined)
      .map((field) => [field, winner[field]] as const);
  });
  const { id, kind, format } = incoming;
  return { id, kind, format, ...Object.fromEntries(merged) };
}

function groupFields({ base, local, incoming }: MergeInput): string[][] {
  const fields = new Set(
    [base ?? {}, local, incoming].flatMap((record) => Object.keys(record)),
  );
  fields.delete('id');
  fields.delete('deleted');
  const single = [...fields].filter((field) => !MONEY.includes(field));
  return [[...MONEY], ...single.map((field) => [field])];
}

function sameFields(
  a: SyncRecord,
  b: SyncRecord | null,
  group: string[],
): boolean {
  return group.every((field) => sameValue(a[field], b?.[field]));
}

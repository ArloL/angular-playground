import { mergeRecord } from './merge';
import { sameValue, SyncRecord } from './sync-record';

/** What this device knows of the server's copy of one record. */
export interface JournalEntry {
  readonly base: SyncRecord | null;
  /** The version of `base`; 0 if the server has none, as far as is known. */
  readonly version: number;
  /** The version before the server was restored, until it is seen again. */
  readonly prior?: number;
  /** Pushed, but the answer has not come: the server may have any of them. */
  readonly sent?: readonly SyncRecord[];
}

/** A record of a newer format, kept until the app can read it. */
export interface HeldRecord {
  readonly version: number;
  readonly blob: string;
  readonly format: number;
  readonly stale?: boolean;
}

/** Everything sync remembers of a space; plain data, to be stored as it is. */
export interface SyncJournal {
  readonly space: string;
  readonly epoch: string | null;
  /** The highest version pulled. */
  readonly cursor: number;
  readonly entries: Readonly<Record<string, JournalEntry>>;
  readonly held: Readonly<Record<string, HeldRecord>>;
  /** Ids of records that can't be decrypted or parsed. */
  readonly unreadable: readonly string[];
}

export interface SyncSnapshot {
  readonly records: ReadonlyMap<string, SyncRecord>;
  readonly journal: SyncJournal;
}

export interface PendingRecord {
  readonly record: SyncRecord;
  readonly version: number;
}

/** A record from the server, decrypted as far as possible. */
export type OpenedRecord = {
  readonly id: string;
  readonly version: number;
  readonly stale?: boolean;
} & (
  | { readonly type: 'record'; readonly record: SyncRecord }
  | { readonly type: 'newer'; readonly format: number; readonly blob: string }
  | { readonly type: 'unreadable' }
);

/** Lost answers in a row for one record that can still be told apart. */
const SENT_KEPT = 100;

export function emptyJournal(space: string): SyncJournal {
  return {
    space,
    epoch: null,
    cursor: 0,
    entries: {},
    held: {},
    unreadable: [],
  };
}

/** Records that differ from the server's, or that it lacks. */
export function pendingRecords({
  records,
  journal,
}: SyncSnapshot): PendingRecord[] {
  return [...records.values()].flatMap((record) => {
    const { base, version } = entryOf(journal, record.id);
    return version > 0 && sameValue(record, base) ? [] : [{ record, version }];
  });
}

/**
 * Takes the server's epoch. A changed one means that the server was restored
 * from a backup or lost the space, and versions known here mean nothing any
 * more: everything is pulled again, and pushed where the server lacks it.
 */
export function withEpoch(
  journal: SyncJournal,
  epoch: string | null,
): { journal: SyncJournal; restored: boolean } {
  if (epoch === journal.epoch) {
    return { journal, restored: false };
  }
  if (journal.epoch === null) {
    return { journal: { ...journal, epoch }, restored: false };
  }
  const entries = Object.entries(journal.entries).map(
    ([id, entry]) =>
      [
        id,
        { ...entry, prior: entry.prior ?? entry.version, version: 0 },
      ] as const,
  );
  return {
    journal: {
      ...emptyJournal(journal.space),
      epoch,
      entries: Object.fromEntries(entries),
    },
    restored: true,
  };
}

/** To be stored before a push goes out: its answer may never arrive. */
export function withSent(
  journal: SyncJournal,
  records: readonly SyncRecord[],
): SyncJournal {
  const entries = { ...journal.entries };
  for (const record of records) {
    const entry = entryOf(journal, record.id);
    const others = (entry.sent ?? []).filter(
      (sent) => !sameValue(sent, record),
    );
    const sent = [...others, record].slice(-SENT_KEPT);
    entries[record.id] = { ...entry, sent };
  }
  return { ...journal, entries };
}

/** The server took `record`; what was edited since stays pending. */
export function withAccepted(
  journal: SyncJournal,
  record: SyncRecord,
  version: number,
): SyncJournal {
  if (version <= entryOf(journal, record.id).version) {
    return journal;
  }
  const entries = {
    ...journal.entries,
    [record.id]: { base: record, version },
  };
  return { ...journal, entries };
}

/** Takes in what the server has; `changed` are the records to store. */
export function absorb(
  { records, journal }: SyncSnapshot,
  opened: readonly OpenedRecord[],
): { journal: SyncJournal; changed: SyncRecord[] } {
  const entries = { ...journal.entries };
  const held = { ...journal.held };
  const unreadable = new Set(journal.unreadable);
  const changed = new Map<string, SyncRecord>();
  for (const item of opened) {
    const { id, version, stale } = item;
    if (held[id]?.version > version) {
      continue;
    }
    delete held[id];
    unreadable.delete(id);
    if (item.type === 'newer') {
      held[id] = { version, stale, blob: item.blob, format: item.format };
      continue;
    }
    if (item.type === 'unreadable') {
      unreadable.add(id);
      continue;
    }
    const entry = entryOf(journal, id, entries);
    if (version <= entry.version) {
      continue;
    }
    const incoming = item.record;
    const local = changed.get(id) ?? records.get(id);
    entries[id] = { base: incoming, version };
    const known =
      // The backup's copy is no newer than what this device had: its own
      // contents stay, and go to the server.
      (stale && version <= (entry.prior ?? 0)) ||
      // This device's own push, of which the answer was lost.
      entry.sent?.some((sent) => sameValue(sent, incoming));
    if (local && known) {
      continue;
    }
    const merged = local
      ? mergeRecord({ base: entry.base, local, incoming, sent: entry.sent })
      : incoming;
    if (!sameValue(merged, local)) {
      changed.set(id, merged);
    }
  }
  return {
    journal: { ...journal, entries, held, unreadable: [...unreadable] },
    changed: [...changed.values()],
  };
}

function entryOf(
  journal: SyncJournal,
  id: string,
  entries = journal.entries,
): JournalEntry {
  return Object.hasOwn(entries, id) ? entries[id] : { base: null, version: 0 };
}

import { encodeBase64Url, randomBytes } from './base64url';
import { mergeRecord } from './merge';
import { sameValue, SyncRecord } from './sync-record';

/**
 * What this device knows of the server's copy of one record. Every edit that is
 * pushed gets a random mark, and travels with the marks of the edits it builds
 * on, the newest last. So a phone can tell what the other had seen: a push of
 * its own whose answer was lost, or less than it has itself.
 */
export interface JournalEntry {
  readonly base: SyncRecord | null;
  /** The version of `base`; 0 if the server has none, as far as is known. */
  readonly version: number;
  /** The edits that this device's copy contains, but for unsent ones. */
  readonly marks: readonly string[];
  /** The state of the last mark, if the server has only an older one. */
  readonly newest?: SyncRecord | null;
  /** Pushed, but the answer has not come: the server may have any of them. */
  readonly sent?: readonly SentRecord[];
}

export interface SentRecord {
  readonly mark: string;
  readonly record: SyncRecord;
}

/** A record of a newer format, kept until the app can read it. */
export interface HeldRecord {
  readonly version: number;
  readonly blob: string;
  readonly format: number;
}

/** Everything sync remembers of a space; plain data, to be stored as it is. */
export interface SyncJournal {
  readonly space: string;
  readonly epoch: string | null;
  /** The highest version pulled. */
  readonly cursor: number;
  readonly entries: Readonly<Record<string, JournalEntry>>;
  readonly held: Readonly<Record<string, HeldRecord>>;
  /** Versions of the records that can't be decrypted or parsed, by id. */
  readonly unreadable: Readonly<Record<string, number>>;
}

export interface SyncSnapshot {
  readonly records: ReadonlyMap<string, SyncRecord>;
  readonly journal: SyncJournal;
}

export interface PendingRecord {
  readonly record: SyncRecord;
  /** The version it is to replace. */
  readonly version: number;
  readonly marks: readonly string[];
  /** False for a state the server had before and lost: it keeps its mark. */
  readonly edited: boolean;
}

/** A record from the server, decrypted as far as possible. */
export type OpenedRecord = {
  readonly id: string;
  readonly version: number;
} & (
  | {
      readonly type: 'record';
      readonly record: SyncRecord;
      readonly marks: readonly string[];
    }
  | { readonly type: 'newer'; readonly format: number; readonly blob: string }
  | { readonly type: 'unreadable' }
);

/** Lost answers in a row for one record that can still be told apart. */
const SENT_KEPT = 100;
/** Edits of one record that a phone may miss and still see its own in it. */
const MARKS_KEPT = 50;

export function emptyJournal(space: string): SyncJournal {
  return {
    space,
    epoch: null,
    cursor: 0,
    entries: {},
    held: {},
    unreadable: {},
  };
}

/** Records that differ from the server's, that it lacks, or has damaged. */
export function pendingRecords({
  records,
  journal,
}: SyncSnapshot): PendingRecord[] {
  return [...records.values()].flatMap((record) => {
    const entry = entryOf(journal, record.id);
    const damaged = ownValue(journal.unreadable, record.id);
    const { base, newest } = entry;
    const last = entry.sent?.at(-1);
    // Set back after a push that may have arrived, it is an edit too.
    const edited =
      !sameValue(record, newest ?? base) ||
      (last !== undefined && !sameValue(record, last.record));
    const lacking = entry.version === 0 || newest || damaged !== undefined;
    if (!edited && !lacking) {
      return [];
    }
    const mark =
      last && sameValue(last.record, record)
        ? last.mark
        : encodeBase64Url(randomBytes(6));
    // The copy here was made from what was sent before, taken or not.
    const sent = entry.sent?.map((push) => push.mark) ?? [];
    const marks = edited
      ? joinMarks(entry.marks, [...sent, mark])
      : entry.marks;
    return [{ record, version: damaged ?? entry.version, marks, edited }];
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
    ([id, entry]) => [id, { ...entry, version: 0 }] as const,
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
  pushed: readonly PendingRecord[],
): SyncJournal {
  const entries = { ...journal.entries };
  for (const { record, marks, edited } of pushed) {
    const mark = marks.at(-1);
    if (!edited || mark === undefined) {
      continue;
    }
    const entry = entryOf(journal, record.id);
    const others = (entry.sent ?? []).filter((sent) => sent.mark !== mark);
    const sent = [...others, { mark, record }].slice(-SENT_KEPT);
    entries[record.id] = { ...entry, sent };
  }
  return { ...journal, entries };
}

/** The server took a record; what was edited since stays pending. */
export function withAccepted(
  journal: SyncJournal,
  { record, marks }: PendingRecord,
  version: number,
): SyncJournal {
  const { id } = record;
  if (version <= entryOf(journal, id).version) {
    return journal;
  }
  const { [id]: damaged, ...unreadable } = journal.unreadable;
  const entries = {
    ...journal.entries,
    [id]: { base: record, version, marks },
  };
  return {
    ...journal,
    entries,
    unreadable: damaged > version ? journal.unreadable : unreadable,
  };
}

/** Takes in what the server has; `changed` are the records to store. */
export function absorb(
  { records, journal }: SyncSnapshot,
  opened: readonly OpenedRecord[],
): { journal: SyncJournal; changed: SyncRecord[] } {
  const entries = { ...journal.entries };
  const held = { ...journal.held };
  const unreadable = { ...journal.unreadable };
  const changed = new Map<string, SyncRecord>();
  for (const item of opened) {
    const { id, version } = item;
    const entry = ownValue(entries, id) ?? NO_ENTRY;
    const newest = Math.max(
      entry.version,
      ownValue(held, id)?.version ?? 0,
      ownValue(unreadable, id) ?? 0,
    );
    if (version < newest) {
      continue;
    }
    delete held[id];
    delete unreadable[id];
    if (item.type === 'newer') {
      held[id] = { version, blob: item.blob, format: item.format };
      continue;
    }
    if (item.type === 'unreadable') {
      unreadable[id] = version;
      continue;
    }
    if (version === entry.version) {
      continue;
    }
    const { record: incoming } = item;
    const marks = joinMarks(entry.marks, item.marks);
    const sent = entry.sent?.filter(({ mark }) => !item.marks.includes(mark));
    const local = changed.get(id) ?? records.get(id);
    entries[id] = { base: incoming, version, marks, sent };
    const newestMark = item.marks.at(-1);
    if (local && newestMark && entry.marks.includes(newestMark)) {
      // An older state, from a backup or from a phone that put back what the
      // server lacked: the copy here contains it, and stays. So does its mark as
      // the newest, or the other phone would take this copy for the older one.
      const marks = joinMarks(item.marks, entry.marks);
      const older = newestMark !== entry.marks.at(-1);
      const newest = older ? (entry.newest ?? entry.base) : undefined;
      entries[id] = { base: incoming, version, marks, sent, newest };
      continue;
    }
    // If it builds on a push from here, only later edits here are local ones.
    const own = entry.sent
      ?.filter(({ mark }) => item.marks.includes(mark))
      .at(-1);
    const last = entry.marks.at(-1);
    const builtOnNewest = last !== undefined && item.marks.includes(last);
    const known = (builtOnNewest && entry.newest) || entry.base;
    const base = own?.record ?? known;
    const merged = local ? mergeRecord({ base, local, incoming }) : incoming;
    if (!sameValue(merged, local)) {
      changed.set(id, merged);
    }
  }
  return {
    journal: { ...journal, entries, held, unreadable },
    changed: [...changed.values()],
  };
}

const NO_ENTRY: JournalEntry = { base: null, version: 0, marks: [] };

function entryOf(journal: SyncJournal, id: string): JournalEntry {
  return ownValue(journal.entries, id) ?? NO_ENTRY;
}

function ownValue<T>(
  values: Readonly<Record<string, T>>,
  id: string,
): T | undefined {
  return Object.hasOwn(values, id) ? values[id] : undefined;
}

function joinMarks(
  known: readonly string[],
  added: readonly string[],
): string[] {
  return [...new Set([...known, ...added])].slice(-MARKS_KEPT);
}

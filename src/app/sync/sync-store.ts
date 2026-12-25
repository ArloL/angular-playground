import { SyncJournal } from './sync-journal';
import { SyncRecord } from './sync-record';

export interface SyncState {
  /** All records of the app, tombstones too, by id. */
  readonly records: ReadonlyMap<string, SyncRecord>;
  /** As last stored; null before the first sync. */
  readonly journal: SyncJournal | null;
}

export interface SyncStep<T> {
  /** Records to add or replace. */
  readonly records?: readonly SyncRecord[];
  readonly journal?: SyncJournal;
  readonly result: T;
}

/** What the app implements to have its records synced. */
export interface SyncStore {
  /**
   * Hands `step` what is stored and stores what it returns, all in one
   * transaction: an edit in between would be lost, and records stored without
   * their journal, or the reverse, would pass for edits. If `step` throws,
   * nothing is stored and the error is passed on. Records and journal are never
   * changed in place, neither here nor by the app.
   */
  transact<T>(step: (state: SyncState) => SyncStep<T>): Promise<T>;
}

import { Injectable } from '@angular/core';
import { Invite } from '../sync/invite';
import { SyncJournal } from '../sync/sync-journal';
import { SyncRecord } from '../sync/sync-record';
import { SyncState, SyncStep } from '../sync/sync-store';
import { LedgerRecord, RecordId, Row } from './records';

const NAME = 'apezzi';
const VERSION = 1;
/** Rows by id: what the two people share. */
const RECORDS = 'records';
/** What belongs to this phone alone. */
const DEVICE = 'device';
const ME = 'me';
/** Holds the secret: never log or export it. */
const INVITE = 'invite';
const JOURNAL = 'journal';

export interface Contents {
  readonly rows: Row[];
  readonly me: RecordId | null;
  /** Of the space this phone syncs with; null while it keeps to itself. */
  readonly invite: Invite | null;
}

/** A shared ledger and who of it I am. */
export interface Membership extends SyncState {
  readonly me: RecordId;
  readonly invite: Invite;
}

export interface Changes {
  readonly add?: readonly Row[];
  /** Applied to the record as stored at that moment; may throw to refuse. */
  readonly edit?: readonly {
    readonly id: RecordId;
    readonly apply: (current: LedgerRecord | undefined) => LedgerRecord;
  }[];
  readonly me?: RecordId;
  /** Refused unless these are stored: joining may just have replaced them. */
  readonly needs?: readonly RecordId[];
}

@Injectable({ providedIn: 'root' })
export class LedgerDatabase {
  private connection: Promise<IDBDatabase> | null = null;

  public read(): Promise<Contents> {
    return this.transact('readonly', (transaction) => {
      const rows = transaction.objectStore(RECORDS).getAll();
      const me = transaction.objectStore(DEVICE).get(ME);
      const invite = transaction.objectStore(DEVICE).get(INVITE);
      return () => ({
        rows: rows.result,
        me: me.result ?? null,
        invite: invite.result ?? null,
      });
    });
  }

  /** One step of sync, see `SyncStore`, and the rows it wrote. */
  public sync<T>(
    step: (state: SyncState) => SyncStep<T>,
  ): Promise<{ result: T; written: Row[] }> {
    return this.transact('readwrite', (transaction, refuse) => {
      const records = transaction.objectStore(RECORDS);
      const device = transaction.objectStore(DEVICE);
      const rows: IDBRequest<Row[]> = records.getAll();
      const journal: IDBRequest<SyncJournal | undefined> = device.get(JOURNAL);
      let outcome: { result: T; written: Row[] };
      // The last request, so the rows are there too.
      journal.onsuccess = () => {
        try {
          const next = step({
            records: new Map(rows.result.map((row) => [row.id, toSync(row)])),
            journal: journal.result ?? null,
          });
          const written = (next.records ?? []).map(fromSync);
          written.forEach((row) => records.put(row));
          if (next.journal) {
            device.put(next.journal, JOURNAL);
          }
          outcome = { result: next.result, written };
        } catch (error) {
          refuse(error);
        }
      };
      return () => outcome;
    });
  }

  /** Stores the invite unless there is one, and returns the one in effect. */
  public share(invite: Invite): Promise<Invite> {
    return this.transact('readwrite', (transaction) => {
      const device = transaction.objectStore(DEVICE);
      const stored: IDBRequest<Invite | undefined> = device.get(INVITE);
      stored.onsuccess = () => {
        if (!stored.result) {
          device.put(invite, INVITE);
        }
      };
      return () => stored.result ?? invite;
    });
  }

  /** Puts a shared ledger in the place of everything here. */
  public replace({
    records,
    journal,
    me,
    invite,
  }: Membership): Promise<Contents> {
    const rows = [...records.values()].map(fromSync);
    return this.transact('readwrite', (transaction) => {
      const stored = transaction.objectStore(RECORDS);
      stored.clear();
      rows.forEach((row) => stored.put(row));
      const device = transaction.objectStore(DEVICE);
      device.put(me, ME);
      device.put(invite, INVITE);
      device.put(journal, JOURNAL);
      return () => ({ rows, me, invite });
    });
  }

  /** Writes all changes or none and returns the rows written. */
  public write({
    add = [],
    edit = [],
    needs = [],
    me,
  }: Changes): Promise<Row[]> {
    return this.transact('readwrite', (transaction, refuse) => {
      const records = transaction.objectStore(RECORDS);
      const written: Row[] = [];
      const put = (row: Row) => {
        records.put(row);
        written.push(row);
      };
      for (const id of needs) {
        const found = records.count(id);
        found.onsuccess = () => {
          if (!found.result) {
            refuse(new Error('The ledger was replaced'));
          }
        };
      }
      add.forEach(put);
      for (const { id, apply } of edit) {
        const stored: IDBRequest<Row | undefined> = records.get(id);
        stored.onsuccess = () => {
          try {
            put({
              ...stored.result,
              id,
              current: apply(stored.result?.current),
            });
          } catch (error) {
            refuse(error);
          }
        };
      }
      if (me !== undefined) {
        transaction.objectStore(DEVICE).put(me, ME);
      }
      return () => written;
    });
  }

  /** iOS drops connections of apps in the background, so reopen once. */
  private async transact<T>(
    mode: IDBTransactionMode,
    work: (
      transaction: IDBTransaction,
      refuse: (reason: unknown) => void,
    ) => () => T,
  ): Promise<T> {
    try {
      return await this.attempt(mode, work);
    } catch {
      const connection = this.connection;
      this.connection = null;
      connection?.then(
        (database) => database.close(),
        () => undefined,
      );
      return this.attempt(mode, work);
    }
  }

  private async attempt<T>(
    mode: IDBTransactionMode,
    work: (
      transaction: IDBTransaction,
      refuse: (reason: unknown) => void,
    ) => () => T,
  ): Promise<T> {
    this.connection ??= this.open();
    const database = await this.connection;
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction([RECORDS, DEVICE], mode, {
        durability: 'strict',
      });
      const refuse = (reason: unknown) => {
        reject(reason);
        transaction.abort();
      };
      let result: () => T;
      try {
        result = work(transaction, refuse);
      } catch (error) {
        refuse(error);
        return;
      }
      transaction.oncomplete = () => resolve(result());
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Transaction aborted'));
    });
  }

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(RECORDS, { keyPath: 'id' });
        request.result.createObjectStore(DEVICE);
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const forget = () => {
          database.close();
          this.connection = null;
        };
        database.onclose = forget;
        database.onversionchange = forget;
        resolve(database);
      };
    });
  }
}

function toSync({ id, current }: Row): SyncRecord {
  return { ...current, id };
}

export function fromSync({ id, ...current }: SyncRecord): Row {
  return { id, current: current as unknown as LedgerRecord };
}

import { Injectable } from '@angular/core';
import { LedgerRecord, RecordId, Row } from './records';

const NAME = 'apezzi';
const VERSION = 1;
/** Rows by id: what the two people share. */
const RECORDS = 'records';
/** What belongs to this phone alone. */
const DEVICE = 'device';
const ME = 'me';

export interface Contents {
  readonly rows: Row[];
  readonly me: RecordId | null;
}

export interface Changes {
  readonly add?: readonly Row[];
  /** Applied to the record as stored at that moment; may throw to refuse. */
  readonly edit?: readonly {
    readonly id: RecordId;
    readonly apply: (current: LedgerRecord | undefined) => LedgerRecord;
  }[];
  readonly me?: RecordId;
}

@Injectable({ providedIn: 'root' })
export class LedgerDatabase {
  private connection: Promise<IDBDatabase> | null = null;

  public read(): Promise<Contents> {
    return this.transact('readonly', (transaction) => {
      const rows = transaction.objectStore(RECORDS).getAll();
      const me = transaction.objectStore(DEVICE).get(ME);
      return () => ({ rows: rows.result, me: me.result ?? null });
    });
  }

  /** Writes all changes or none and returns the rows written. */
  public write({ add = [], edit = [], me }: Changes): Promise<Row[]> {
    return this.transact('readwrite', (transaction, refuse) => {
      const records = transaction.objectStore(RECORDS);
      const written: Row[] = [];
      const put = (row: Row) => {
        records.put(row);
        written.push(row);
      };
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

import { computed, signal } from '@angular/core';
import { fromSync, Membership } from '../ledger/ledger-database';
import { isLive, RecordId } from '../ledger/records';
import { Invite } from '../sync/invite';
import { SyncClient, SyncStatus } from '../sync/sync-client';
import { SyncScheduler } from '../sync/sync-scheduler';
import { SyncState, SyncStep, SyncStore } from '../sync/sync-store';

/** A shared ledger in memory, to look at before this phone joins it. */
export class SharedLedger implements SyncStore {
  private state = signal<SyncState>({ records: new Map(), journal: null });
  private client: SyncClient;
  private scheduler: SyncScheduler;

  private currentStatus = signal<SyncStatus | null>(null);
  public readonly status = this.currentStatus.asReadonly();

  private rows = computed(() =>
    [...this.state().records.values()].map(fromSync),
  );
  /** Null until both have arrived. */
  public readonly people = computed(() => {
    const people = this.rows()
      .filter((row) => isLive(row, 'person'))
      .sort((a, b) => a.current.name.localeCompare(b.current.name));
    return people.length === 2 ? people : null;
  });
  public readonly entryCount = computed(
    () =>
      this.rows().filter(
        (row) => isLive(row, 'expense') || isLive(row, 'payment'),
      ).length,
  );

  constructor(private readonly invite: Invite) {
    this.client = new SyncClient(this, invite, {
      onStatus: (status) => this.currentStatus.set(status),
    });
    this.scheduler = new SyncScheduler(() => this.client.sync());
    this.scheduler.start();
  }

  public async transact<T>(
    step: (state: SyncState) => SyncStep<T>,
  ): Promise<T> {
    const { records = [], journal, result } = step(this.state());
    if (records.length || journal) {
      this.state.update((state) => ({
        records: new Map([
          ...state.records,
          ...records.map((record) => [record.id, record] as const),
        ]),
        journal: journal ?? state.journal,
      }));
    }
    return result;
  }

  /** What this phone will have if it joins as `me`. */
  public membership(me: RecordId): Membership {
    return { ...this.state(), me, invite: this.invite };
  }

  public stop(): void {
    this.scheduler.stop();
    this.client.stop();
  }
}

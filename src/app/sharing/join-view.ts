import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { ConfirmDialog } from '../confirm/confirm-dialog';
import { SaveError } from '../confirm/save-error';
import { Ledger } from '../ledger/ledger';
import { Person, Row } from '../ledger/records';
import { Standing } from '../payment/standing';
import { Invite } from '../sync/invite';
import { SharedLedger } from './shared-ledger';
import { ShareLink } from './share-link';
import { Sharing } from './sharing';
import { signOf } from './sync-sign';

/** Asks which of the two people I am, and takes over the shared ledger. */
@Component({
  selector: 'apezzi-join-view',
  imports: [ConfirmDialog, NgTemplateOutlet, SaveError, ShareLink, Standing],
  templateUrl: './join-view.html',
  styles: `
    .way {
      align-items: center;
      display: flex;
      gap: 0.5rem;
      justify-content: center;
      max-width: 100%;
    }

    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class JoinView {
  private ledger = inject(Ledger);
  private sharing = inject(Sharing);
  private router = inject(Router);

  /** Null if the link can't be used here. */
  public readonly invite = input.required<Invite | null>();

  protected shared = signal<SharedLedger | null>(null);
  protected people = this.ledger.people;
  /** For this invite, whatever `crossed` says. */
  protected insisting = linkedSignal({
    source: this.invite,
    computation: () => false,
  });
  /**
   * This phone has shared too. If each followed the other's link, they would
   * swap ledgers and never meet; so only the higher space gives way unasked.
   * Both phones find the same one, without a connection.
   */
  protected crossed = computed(() => {
    const own = this.ledger.invite()?.space;
    const other = this.invite()?.space;
    return !!own && !!other && own < other && !this.insisting();
  });
  protected own = {
    count: computed(() => this.ledger.entries().length),
    balance: this.ledger.balance,
  };
  /** Whether joining replaces more than names. */
  private replaces = computed(
    () =>
      this.own.count() > 0 ||
      (this.ledger.opening()?.current.balance.amount ?? 0) > 0,
  );
  protected trouble = computed(() => {
    const status = this.shared()?.status();
    if (!status) return null;
    return status.state === 'synced' && !status.held && !status.unreadable
      ? {
          icon: 'fa-hourglass-half',
          label: 'Nothing here yet, open the app on the other phone',
          tone: '',
          stuck: false,
        }
      : signOf(status);
  });
  /** Who I would be, while asking. */
  protected asking = signal<Row<Person> | null>(null);
  protected busy = signal(false);
  protected failed = signal(false);

  constructor() {
    effect((onCleanup) => {
      const invite = this.invite();
      if (!invite) return;
      const shared = new SharedLedger(invite);
      this.shared.set(shared);
      onCleanup(() => {
        shared.stop();
        this.shared.set(null);
      });
    });
  }

  protected async choose(me: Row<Person>) {
    if (this.replaces()) {
      this.asking.set(me);
      return;
    }
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      await this.join(me);
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  protected joinAsAsked = async () => {
    const me = this.asking();
    if (me) {
      await this.join(me);
    }
  };

  protected leave() {
    this.sharing.dismiss();
  }

  private async join(me: Row<Person>) {
    const shared = this.shared();
    if (!shared) return;
    await this.ledger.join(shared.membership(me.id));
    await this.router.navigate(['/'], { replaceUrl: true });
    this.sharing.dismiss();
  }
}

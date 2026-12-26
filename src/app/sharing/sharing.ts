import { DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { Ledger } from '../ledger/ledger';
import { createInvite, Invite, inviteLink, parseInvite } from '../sync/invite';
import { SyncClient, SyncStatus } from '../sync/sync-client';
import { SyncScheduler } from '../sync/sync-scheduler';

/** An invite that was opened or pasted; null if it can't be used here. */
export interface OpenedInvite {
  readonly invite: Invite | null;
}

export interface Refusal {
  readonly icon: string;
  readonly label: string;
  readonly text: string;
}

/** Keeps a shared ledger in sync, and handles invites to one. */
@Injectable({ providedIn: 'root' })
export class Sharing {
  private ledger = inject(Ledger);
  private document = inject(DOCUMENT);

  /** Without a server beside the app there is nothing to share through. */
  public readonly available = environment.sync;

  private currentStatus = signal<SyncStatus | null>(null);
  /** Null while this phone keeps its ledger to itself. */
  public readonly status = this.currentStatus.asReadonly();

  private openedInvite = signal<OpenedInvite | null>(null);
  /** Waits for an answer. */
  public readonly opened = this.openedInvite.asReadonly();

  private stop: () => void = () => undefined;
  private scheduler: SyncScheduler | null = null;

  constructor() {
    effect((onCleanup) => {
      const invite = this.ledger.invite();
      if (invite) {
        this.connect(invite);
      }
      onCleanup(() => this.stop());
    });
    this.ledger.changed.subscribe(() => this.scheduler?.changed());
  }

  /** The link that lets the other phone join. Whoever has it can read all. */
  public async link(): Promise<string> {
    const invite = await this.ledger.share(createInvite(this.server()));
    return inviteLink(this.document.baseURI, invite);
  }

  /** Asks about the invite in a link that was opened. */
  public open(link: string): void {
    this.openedInvite.set({ invite: this.usable(link) });
  }

  /** Asks about the invite in a pasted text; false if there is none to use. */
  public accept(text: string): boolean {
    const invite = this.usable(text);
    if (invite) {
      this.openedInvite.set({ invite });
    }
    return invite !== null;
  }

  /** Why `accept` refuses a text, without repeating what may be secret. */
  public refusalOf(text: string): Refusal {
    const own = place(this.server());
    const foreign = parseInvite(text);
    if (foreign) {
      return {
        icon: 'fa-link-slash',
        label: 'This link belongs to another app',
        text: `${place(foreign.server)} ≠ ${own}`,
      };
    }
    return /#join=./.test(text)
      ? {
          icon: 'fa-scissors',
          label: 'This link is damaged or incomplete',
          text: `${own}#join=…`,
        }
      : {
          icon: 'fa-link-slash',
          label: 'This is not the link from the other phone',
          text: `≠ ${own}#join=…`,
        };
  }

  public dismiss(): void {
    this.openedInvite.set(null);
  }

  /** Whoever runs another server could have made up a link to it. */
  private usable(text: string): Invite | null {
    const invite = parseInvite(text);
    return this.available && invite?.server === this.server() ? invite : null;
  }

  private server(): string {
    return new URL('sync.php', this.document.baseURI).href;
  }

  private connect(invite: Invite) {
    const client = new SyncClient(this.ledger, invite, {
      onStatus: (status) => this.currentStatus.set(status),
    });
    const scheduler = new SyncScheduler(() => client.sync());
    this.stop = () => {
      scheduler.stop();
      client.stop();
      this.currentStatus.set(null);
    };
    this.scheduler = scheduler;
    scheduler.start();
  }
}

/** Where the app of a server lies, as in its links. */
function place(server: string): string {
  const { host, pathname } = new URL(server);
  return host + pathname.replace(/[^/]*$/, '');
}

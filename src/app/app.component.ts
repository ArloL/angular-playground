import { Component, computed, effect, inject, OnInit } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Ledger } from './ledger/ledger';
import { PeopleForm } from './people/people-form';
import { AppUpdate } from './settings/app-update';
import { InviteField } from './sharing/invite-field';
import { JoinView } from './sharing/join-view';
import { Sharing } from './sharing/sharing';
import { SyncSign } from './sharing/sync-sign';

@Component({
  selector: 'app-root',
  imports: [
    InviteField,
    JoinView,
    PeopleForm,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    SyncSign,
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent implements OnInit {
  private ledger = inject(Ledger);
  private sharing = inject(Sharing);

  protected state = this.ledger.state;
  protected people = this.ledger.people;
  protected canShare = this.sharing.available;
  /** An invite to answer, unless this phone has already followed it. */
  protected joining = computed(() => {
    const opened = this.sharing.opened();
    const space = this.ledger.invite()?.space;
    return space && opened?.invite?.space === space ? null : opened;
  });

  constructor() {
    inject(AppUpdate); // Listens from now on.
    // Otherwise the browser may clear the data when space runs low.
    const asking = effect(() => {
      if (this.people()) {
        asking.destroy();
        navigator.storage?.persist?.().catch(console.error);
      }
    });
  }

  public ngOnInit() {
    this.load();
  }

  protected load() {
    this.ledger.load();
  }
}

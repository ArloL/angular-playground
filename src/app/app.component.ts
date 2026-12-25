import { Component, effect, inject, OnInit } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Ledger } from './ledger/ledger';
import { PeopleForm } from './people/people-form';

@Component({
  selector: 'app-root',
  imports: [PeopleForm, RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent implements OnInit {
  private ledger = inject(Ledger);

  protected state = this.ledger.state;
  protected people = this.ledger.people;

  constructor() {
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

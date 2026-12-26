import {
  afterNextRender,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { ConfirmDialog } from '../confirm/confirm-dialog';
import { ExpenseForm } from '../expense/expense-form';
import { effectOn } from '../ledger/balance';
import { categoryOf } from '../ledger/categories';
import { Entry, Ledger, Settlement } from '../ledger/ledger';
import { MoneyPipe } from '../ledger/money-pipe';
import { formatPlainDate, PlainDate } from '../ledger/plain-date';
import { totalOf } from '../ledger/records';
import { SignedMoneyPipe } from '../ledger/signed-money-pipe';
import { Today } from '../ledger/today';
import { Standing } from '../payment/standing';
import { Transfer } from '../payment/transfer';
import { WayHome } from './way-home';

interface Day {
  readonly date: PlainDate;
  readonly label: string;
  readonly entries: Entry[];
}

@Component({
  selector: 'apezzi-home-view',
  imports: [
    ConfirmDialog,
    ExpenseForm,
    MoneyPipe,
    RouterLink,
    SignedMoneyPipe,
    Standing,
    Transfer,
  ],
  templateUrl: './home-view.html',
  styleUrl: './home-view.scss',
})
export class HomeView {
  private ledger = inject(Ledger);
  private today = inject(Today);

  protected totalOf = totalOf;
  protected categoryOf = categoryOf;
  protected effectOn = effectOn;

  protected people = this.ledger.people;
  protected opening = this.ledger.opening;
  protected balance = this.ledger.balance;
  /** What the open dialog asks about. */
  protected settling = signal<Settlement | null>(null);

  protected days = computed<Day[]>(() => {
    const today = this.today.date();
    const days: Day[] = [];
    for (const entry of this.ledger.entries()) {
      const { date } = entry.current;
      if (days.at(-1)?.date !== date) {
        days.push({ date, label: formatPlainDate(date, today), entries: [] });
      }
      days.at(-1)?.entries.push(entry);
    }
    return days;
  });

  constructor() {
    const wayHome = inject(WayHome);
    // On destroy the list is gone already, and with it the place.
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationStart) wayHome.remember();
      });
    afterNextRender(() => wayHome.arrive());
  }

  protected askToSettle() {
    this.settling.set(this.ledger.settlement());
  }

  protected settle = async () => {
    const settlement = this.settling();
    if (settlement) {
      await this.ledger.settle(settlement, this.today.refresh());
    }
  };
}

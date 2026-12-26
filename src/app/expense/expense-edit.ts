import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConfirmDialog } from '../confirm/confirm-dialog';
import { WayHome } from '../home/way-home';
import { categoryOf } from '../ledger/categories';
import { Ledger } from '../ledger/ledger';
import { MoneyPipe } from '../ledger/money-pipe';
import { Expense, isLive, RecordId, Row, totalOf } from '../ledger/records';
import { ExpenseForm } from './expense-form';

@Component({
  selector: 'apezzi-expense-edit',
  imports: [ConfirmDialog, ExpenseForm, MoneyPipe, RouterLink],
  templateUrl: './expense-edit.html',
})
export class ExpenseEdit {
  private ledger = inject(Ledger);
  private wayHome = inject(WayHome);

  public readonly id = input.required<RecordId>();

  protected totalOf = totalOf;
  protected categoryOf = categoryOf;
  protected people = this.ledger.people;
  private live = computed(() => {
    const entry = this.ledger.entries().find(({ id }) => id === this.id());
    return entry && isLive(entry, 'expense') ? entry : null;
  });
  /** Stays when the other phone deletes it, so that the form does too. */
  protected expense = linkedSignal<Row<Expense> | null, Row<Expense> | null>({
    source: this.live,
    computation: (live, previous) =>
      live ?? (previous?.value?.id === this.id() ? previous.value : null),
  });
  protected confirming = signal(false);
  protected gone = computed(
    () => this.expense() !== null && !this.live() && !this.confirming(),
  );

  protected delete = async () => {
    const expense = this.expense();
    if (expense) {
      await this.ledger.delete(expense);
    }
  };

  protected goHome() {
    this.wayHome.go();
  }
}

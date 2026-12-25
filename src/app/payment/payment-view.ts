import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ConfirmDialog } from '../confirm/confirm-dialog';
import { Ledger } from '../ledger/ledger';
import { MoneyPipe } from '../ledger/money-pipe';
import { formatPlainDate } from '../ledger/plain-date';
import { isLive, RecordId } from '../ledger/records';
import { Today } from '../ledger/today';
import { Transfer } from './transfer';

/** A recorded payment: to look at or delete. */
@Component({
  selector: 'apezzi-payment-view',
  imports: [ConfirmDialog, MoneyPipe, RouterLink, Transfer],
  templateUrl: './payment-view.html',
})
export class PaymentView {
  private ledger = inject(Ledger);
  private router = inject(Router);
  private today = inject(Today);

  public readonly id = input.required<RecordId>();

  protected payment = computed(() => {
    const entry = this.ledger.entries().find(({ id }) => id === this.id());
    return entry && isLive(entry, 'payment') ? entry : null;
  });
  protected day = computed(() =>
    formatPlainDate(this.payment()?.current.date ?? '', this.today.date()),
  );
  protected confirming = signal(false);

  protected delete = async () => {
    const payment = this.payment();
    if (payment) {
      await this.ledger.delete(payment);
    }
  };

  protected goHome() {
    this.router.navigate(['/'], { replaceUrl: true });
  }
}

import {
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { Ledger, People } from '../ledger/ledger';
import { formatInput, parseCents } from '../ledger/money';
import { MoneyPipe } from '../ledger/money-pipe';
import { RecordId } from '../ledger/records';
import { Transfer } from '../payment/transfer';

/** What one owed the other before the first entry. */
@Component({
  selector: 'apezzi-opening-form',
  imports: [MoneyPipe, SaveError, Transfer],
  templateUrl: './opening-form.html',
})
export class OpeningForm implements OnInit {
  private ledger = inject(Ledger);

  public readonly people = input.required<People>();

  protected persons = computed(() => [this.people().me, this.people().other]);
  protected amountText = signal('');
  protected debtor = signal<RecordId>('');
  protected saving = signal(false);
  protected failed = signal(false);

  /** Empty means none. */
  protected amount = computed(() =>
    this.amountText().trim() === '' ? 0 : parseCents(this.amountText()),
  );

  protected savable = computed(() => {
    const amount = this.amount();
    const stored = this.ledger.opening()?.current.balance;
    return (
      amount !== null &&
      (amount !== stored?.amount ||
        (amount > 0 && this.debtor() !== stored.debtor))
    );
  });

  public ngOnInit() {
    const balance = this.ledger.opening()?.current.balance;
    this.debtor.set(balance?.debtor ?? this.people().me.id);
    this.amountText.set(balance?.amount ? formatInput(balance.amount) : '');
  }

  protected async save(event: Event) {
    event.preventDefault();
    const amount = this.amount();
    if (amount === null || !this.savable() || this.saving()) return;
    this.saving.set(true);
    this.failed.set(false);
    try {
      await this.ledger.saveOpening({ debtor: this.debtor(), amount });
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.saving.set(false);
    }
  }
}

import {
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { DoneKey } from '../input/done-key';
import { Ledger, People } from '../ledger/ledger';
import { formatInput, parseCents } from '../ledger/money';
import { MoneyPipe } from '../ledger/money-pipe';
import { RecordId } from '../ledger/records';
import { Standing } from '../payment/standing';

/** What one owed the other before the first entry. */
@Component({
  selector: 'apezzi-opening-form',
  imports: [DoneKey, MoneyPipe, SaveError, Standing],
  templateUrl: './opening-form.html',
  styleUrl: './opening-form.scss',
})
export class OpeningForm implements OnInit {
  private ledger = inject(Ledger);

  public readonly people = input.required<People>();

  protected persons = computed(() => [this.people().me, this.people().other]);
  protected amountText = signal('');
  /** Null until chosen: a preselected direction is easily overlooked. */
  protected debtor = signal<RecordId | null>(null);
  protected saving = signal(false);
  protected failed = signal(false);

  /** Empty means none. */
  protected amount = computed(() =>
    this.amountText().trim() === '' ? 0 : parseCents(this.amountText()),
  );

  /** What home will show once this is saved; null while incomplete. */
  protected preview = computed(() => {
    const entered = this.effect(this.amount(), this.debtor());
    const stored = this.ledger.opening()?.current.balance;
    if (entered === null || !stored) return null;
    const before = this.effect(stored.amount, stored.debtor) ?? 0;
    return this.ledger.balance() - before + entered;
  });

  protected savable = computed(() => {
    const amount = this.amount();
    const stored = this.ledger.opening()?.current.balance;
    return (
      this.preview() !== null &&
      (amount !== stored?.amount ||
        (amount > 0 && this.debtor() !== stored.debtor))
    );
  });

  public ngOnInit() {
    const balance = this.ledger.opening()?.current.balance;
    if (balance?.amount) {
      this.debtor.set(balance.debtor);
      this.amountText.set(formatInput(balance.amount));
    }
  }

  protected async save() {
    const amount = this.amount();
    if (amount === null || !this.savable() || this.saving()) return;
    this.saving.set(true);
    this.failed.set(false);
    try {
      const debtor = this.debtor() ?? this.people().me.id;
      await this.ledger.saveOpening({ debtor, amount });
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.saving.set(false);
    }
  }

  private effect(
    amount: number | null,
    debtor: RecordId | null,
  ): number | null {
    if (amount === 0) return 0;
    if (amount === null || debtor === null) return null;
    return debtor === this.people().me.id ? -amount : amount;
  }
}

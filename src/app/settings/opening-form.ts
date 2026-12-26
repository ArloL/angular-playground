import { Component, computed, inject, input, signal } from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { AmountField } from '../input/amount-field';
import { chosenPerson } from '../ledger/chosen-person';
import { Ledger, People } from '../ledger/ledger';
import { formatInput, parseCents } from '../ledger/money';
import { RecordId } from '../ledger/records';
import { Standing } from '../payment/standing';

/** What one owed the other before the first entry. */
@Component({
  selector: 'apezzi-opening-form',
  imports: [AmountField, SaveError, Standing],
  templateUrl: './opening-form.html',
  styleUrl: './opening-form.scss',
})
export class OpeningForm {
  private ledger = inject(Ledger);

  public readonly people = input.required<People>();

  protected persons = computed(() => [this.people().me, this.people().other]);
  private stored = computed(() => {
    const balance = this.ledger.opening()?.current.balance;
    return balance?.amount ? balance : null;
  });
  /** These two are null until entered, so that a change elsewhere shows. */
  protected typedAmount = signal<string | null>(null);
  protected chosenDebtor = chosenPerson(this.people);
  protected amountText = computed(() => {
    const amount = this.stored()?.amount;
    return this.typedAmount() ?? (amount ? formatInput(amount) : '');
  });
  /** Null until chosen: a preselected direction is easily overlooked. */
  protected debtor = computed(
    () => this.chosenDebtor()?.id ?? this.stored()?.debtor ?? null,
  );
  protected saving = signal(false);
  protected failed = signal(false);

  /** Empty means none. */
  protected amount = computed(() =>
    this.amountText().trim() === '' ? 0 : parseCents(this.amountText()),
  );

  /** What the other person owes me from before; null while incomplete. */
  protected start = computed(() => this.effect(this.amount(), this.debtor()));

  /** What home will show once this is saved; null while incomplete. */
  protected preview = computed(() => {
    const entered = this.start();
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

  protected async save() {
    const amount = this.amount();
    if (amount === null || !this.savable() || this.saving()) return;
    this.saving.set(true);
    this.failed.set(false);
    try {
      const debtor = this.debtor() ?? this.people().me.id;
      await this.ledger.saveOpening({ debtor, amount });
      this.typedAmount.set(null);
      this.chosenDebtor.set(null);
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

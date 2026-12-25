import {
  Component,
  computed,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { DoneKey } from '../input/done-key';
import { CATEGORIES } from '../ledger/categories';
import { Ledger, People } from '../ledger/ledger';
import { formatInput, parseCents, splitInHalf } from '../ledger/money';
import { MoneyPipe } from '../ledger/money-pipe';
import { PlainDate } from '../ledger/plain-date';
import { Expense, RecordId, Row, Shares, totalOf } from '../ledger/records';
import { Today } from '../ledger/today';

/** Enters an expense, or edits the one given. */
@Component({
  selector: 'apezzi-expense-form',
  imports: [DoneKey, MoneyPipe, SaveError],
  templateUrl: './expense-form.html',
  styleUrl: './expense-form.scss',
})
export class ExpenseForm implements OnInit {
  private ledger = inject(Ledger);
  private today = inject(Today);

  public readonly people = input.required<People>();
  public readonly expense = input<Row<Expense> | null>(null);
  public readonly saved = output<void>();

  protected categories = CATEGORIES;
  protected persons = computed(() => [this.people().me, this.people().other]);

  protected amountText = signal('');
  protected category = signal(CATEGORIES[0].key);
  protected note = signal('');
  /** Null follows the current day. */
  private chosenDate = signal<PlainDate | null>(null);
  protected date = computed(() => this.chosenDate() ?? this.today.date());
  protected chosenPayer = signal<RecordId | null>(null);
  protected payer = computed(() => this.chosenPayer() ?? this.people().me.id);
  protected exact = signal(false);
  /** The share that was typed; the other person bears the rest. */
  private typedShare = signal<{ id: RecordId; text: string } | null>(null);
  /** My share as stored, in effect until one is typed. */
  private storedShare = signal<number | null>(null);
  /** The expense as this form was filled from it. */
  private before: Row<Expense> | null = null;

  protected saving = signal(false);
  protected failed = signal(false);

  protected amount = computed(() => parseCents(this.amountText()));

  protected amountUnclear = computed(
    () => this.amountText().trim() !== '' && this.amount() === null,
  );

  /** Null while they can't add up to the amount. */
  protected shares = computed<Shares | null>(() => {
    const amount = this.amount();
    if (amount === null) return null;
    const { me, other } = this.people();
    if (this.exact()) {
      const typed = this.typedShare();
      const id = typed?.id ?? me.id;
      const share = typed ? parseCents(typed.text) : this.storedShare();
      if (typed || share !== null) {
        if (share === null || share > amount) return null;
        return {
          [id]: share,
          [id === me.id ? other.id : me.id]: amount - share,
        };
      }
    }
    const halves = splitInHalf(amount);
    const payer = this.payer();
    return {
      [payer]: halves.payer,
      [payer === me.id ? other.id : me.id]: halves.other,
    };
  });

  protected valid = computed(
    () => (this.amount() ?? 0) > 0 && this.shares() !== null,
  );

  public ngOnInit() {
    // Read once: a change arriving later must not replace what is typed.
    this.before = this.expense();
    const expense = this.before?.current;
    if (!expense) return;
    const amount = totalOf(expense);
    this.amountText.set(formatInput(amount));
    this.category.set(expense.category);
    this.note.set(expense.note);
    this.chosenDate.set(expense.date);
    this.chosenPayer.set(expense.payer);
    if (expense.shares[expense.payer] !== splitInHalf(amount).payer) {
      this.exact.set(true);
      this.storedShare.set(expense.shares[this.people().me.id] ?? 0);
    }
  }

  protected shareText(id: RecordId): string {
    const typed = this.typedShare();
    return typed?.id === id ? typed.text : '';
  }

  /**
   * The share in effect, as a placeholder: typing then replaces it, whereas
   * WebKit drops a selection made on focus and types into the old number.
   */
  protected shareInEffect(id: RecordId): string {
    const share = this.shares()?.[id];
    return share === undefined ? '' : formatInput(share);
  }

  protected typeShare(id: RecordId, text: string) {
    this.typedShare.set(text.trim() === '' ? null : { id, text });
  }

  protected chooseSplit(exact: boolean) {
    if (exact === this.exact()) return;
    this.exact.set(exact);
    this.typedShare.set(null);
    this.storedShare.set(null);
  }

  /** Clearing the field brings the date back. */
  protected chooseDate(field: HTMLInputElement) {
    if (field.value) {
      this.chosenDate.set(field.value);
    } else {
      field.value = this.date();
    }
  }

  protected async save() {
    const shares = this.shares();
    if (!shares || !this.valid() || this.saving()) return;
    this.saving.set(true);
    this.failed.set(false);
    this.today.refresh();
    const fields = {
      shares,
      category: this.category(),
      note: this.note().trim(),
      date: this.date(),
      payer: this.payer(),
    };
    try {
      if (this.before) {
        await this.ledger.updateExpense(this.before, fields);
      } else {
        await this.ledger.addExpense(fields);
        this.clear();
      }
      this.saved.emit();
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.saving.set(false);
    }
  }

  private clear() {
    this.amountText.set('');
    this.category.set(CATEGORIES[0].key);
    this.note.set('');
    this.chosenDate.set(null);
    this.chosenPayer.set(null);
    this.chooseSplit(false);
  }
}

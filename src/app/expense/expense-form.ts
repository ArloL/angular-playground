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
  imports: [MoneyPipe, SaveError],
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
    const typed = this.exact() ? this.typedShare() : null;
    if (typed) {
      const share = parseCents(typed.text);
      if (share === null || share > amount) return null;
      const rest = typed.id === me.id ? other.id : me.id;
      return { [typed.id]: share, [rest]: amount - share };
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
    const expense = this.expense()?.current;
    if (!expense) return;
    const amount = totalOf(expense);
    this.amountText.set(formatInput(amount));
    this.category.set(expense.category);
    this.note.set(expense.note);
    this.chosenDate.set(expense.date);
    this.chosenPayer.set(expense.payer);
    if (expense.shares[expense.payer] !== splitInHalf(amount).payer) {
      const { id } = this.people().me;
      this.exact.set(true);
      this.typedShare.set({ id, text: formatInput(expense.shares[id] ?? 0) });
    }
  }

  protected shareText(id: RecordId): string {
    const typed = this.typedShare();
    if (typed?.id === id) return typed.text;
    const share = this.shares()?.[id];
    return share === undefined ? '' : formatInput(share);
  }

  protected typeShare(id: RecordId, text: string) {
    this.typedShare.set({ id, text });
  }

  protected chooseSplit(exact: boolean) {
    this.exact.set(exact);
    this.typedShare.set(null);
  }

  protected chooseDate(value: string) {
    this.chosenDate.set(value || null);
  }

  protected async save(event: Event) {
    event.preventDefault();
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
      const expense = this.expense();
      if (expense) {
        await this.ledger.updateExpense(expense, fields);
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

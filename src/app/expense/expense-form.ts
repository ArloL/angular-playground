import {
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  OnInit,
  output,
  signal,
  untracked,
} from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { AmountField } from '../input/amount-field';
import { DoneKey } from '../input/done-key';
import { CATEGORIES } from '../ledger/categories';
import { chosenPerson, samePlace } from '../ledger/chosen-person';
import { Ledger, People } from '../ledger/ledger';
import {
  formatInput,
  parseCents,
  refusalOf,
  splitInHalf,
} from '../ledger/money';
import { MoneyPipe } from '../ledger/money-pipe';
import { PlainDate } from '../ledger/plain-date';
import {
  Expense,
  newId,
  RecordId,
  Row,
  Shares,
  totalOf,
} from '../ledger/records';
import { Today } from '../ledger/today';
import { ChosenShare, Draft, FormDraft } from './form-draft';

/** Enters an expense, or edits the one given. */
@Component({
  selector: 'apezzi-expense-form',
  imports: [AmountField, DoneKey, MoneyPipe, SaveError],
  templateUrl: './expense-form.html',
  styleUrl: './expense-form.scss',
})
export class ExpenseForm implements OnInit {
  private ledger = inject(Ledger);
  private today = inject(Today);
  private formDraft = inject(FormDraft);
  private injector = inject(Injector);

  public readonly people = input.required<People>();
  public readonly expense = input<Row<Expense> | null>(null);
  /** It was deleted on the other phone: what was typed stays, but can't be saved. */
  public readonly gone = input(false);
  public readonly saved = output<void>();

  protected categories = CATEGORIES;
  protected persons = computed(() => [this.people().me, this.people().other]);

  protected amountText = signal('');
  protected category = signal(CATEGORIES[0].key);
  protected note = signal('');
  private chosenDate = signal<PlainDate | null>(null);
  /** The day of a new expense, however late it is saved. */
  private typedOn = signal<PlainDate | null>(null);
  protected date = computed(
    () => this.chosenDate() ?? this.typedOn() ?? this.today.date(),
  );
  protected chosenPayer = chosenPerson<{ id: RecordId }>(this.people);
  protected payer = computed(() => (this.chosenPayer() ?? this.people().me).id);
  protected exact = signal(false);
  /**
   * The share that was typed or stored; the other person bears the rest of the
   * `total` it was meant for. With another total neither share counts any more.
   */
  private chosenShare = chosenPerson<ChosenShare>(this.people);
  /** The id a new expense will have. */
  private newId = signal(newId());
  /** The expense as this form was filled from it. */
  private before: Row<Expense> | null = null;

  protected saving = signal(false);
  protected failed = signal(false);

  protected amount = computed(() => parseCents(this.amountText()));

  /** Null while they can't add up to the amount. */
  protected shares = computed<Shares | null>(() => {
    const amount = this.amount();
    if (amount === null) return null;
    const { me, other } = this.people();
    const chosen = this.exact() ? this.chosenShare() : null;
    if (chosen) {
      return (chosen.total ?? amount) === amount ? this.chosenShares() : null;
    }
    const halves = splitInHalf(amount);
    const payer = this.payer();
    return {
      [payer]: halves.payer,
      [payer === me.id ? other.id : me.id]: halves.other,
    };
  });

  /** What was chosen, whether or not it still fits the amount. */
  private chosenShares = computed<Shares | null>(() => {
    const chosen = this.chosenShare();
    if (!chosen) return null;
    const { id, cents } = chosen;
    const total = chosen.total ?? this.amount();
    if (cents === null || total === null || cents > total) return null;
    const { me, other } = this.people();
    return { [id]: cents, [id === me.id ? other.id : me.id]: total - cents };
  });

  /** The shares that no longer add up, as the total was changed after them. */
  protected outdatedShares = computed(() => {
    const chosen = this.chosenShares();
    const amount = this.amount();
    if (!this.exact() || !chosen || !amount || this.shares()) return null;
    return this.persons().map(({ id }) => chosen[id] ?? 0);
  });

  /** The typed share, if it is more than the amount. */
  protected tooLargeShare = computed(() => {
    const cents = (this.exact() && this.chosenShare()?.cents) || 0;
    const amount = this.amount();
    return amount !== null && cents > amount && !this.outdatedShares()
      ? cents
      : null;
  });

  /** Why the typed share can't be read. */
  protected unclearShare = computed(() =>
    this.exact() ? refusalOf(this.chosenShare()?.text ?? '') : null,
  );

  /** The rest alone, such as another payer, is no entry yet. */
  private typed = computed(
    () =>
      this.amountText().trim() !== '' ||
      this.note().trim() !== '' ||
      this.chosenShare() !== null,
  );

  private draft = computed<Draft | null>(() => {
    if (!this.typed()) return null;
    const { me, other } = this.people();
    return {
      id: this.newId(),
      people: [me.id, other.id],
      amountText: this.amountText(),
      category: this.category(),
      note: this.note(),
      typedOn: this.typedOn(),
      date: this.chosenDate(),
      payer: this.chosenPayer()?.id ?? null,
      exact: this.exact(),
      share: this.chosenShare(),
    };
  });

  protected valid = computed(
    () => (this.amount() ?? 0) > 0 && this.shares() !== null,
  );

  public ngOnInit() {
    // Read once: a change arriving later must not replace what is typed.
    this.before = this.expense();
    const expense = this.before?.current;
    if (!expense) {
      this.restore(this.formDraft.read());
      this.followDraft();
      return;
    }
    const amount = totalOf(expense);
    this.amountText.set(formatInput(amount));
    this.category.set(expense.category);
    this.note.set(expense.note);
    this.chosenDate.set(expense.date);
    this.chosenPayer.set({ id: expense.payer });
    if (expense.shares[expense.payer] !== splitInHalf(amount).payer) {
      this.exact.set(true);
      const { id } = this.people().me;
      const cents = expense.shares[id] ?? 0;
      this.chosenShare.set({ id, text: null, cents, total: amount });
    }
  }

  private followDraft() {
    const { injector } = this;
    // Saved already, but home was left meanwhile, or the app was killed.
    effect(
      () => {
        if (this.ledger.has(this.newId())) untracked(() => this.clear());
      },
      { injector },
    );
    effect(
      () => {
        const typed = this.typed();
        untracked(() =>
          this.typedOn.update((day) =>
            typed ? (day ?? this.today.refresh()) : null,
          ),
        );
      },
      { injector },
    );
    // What was given up yesterday must not shape the next entry.
    effect(
      () => {
        this.today.date();
        untracked(() => {
          if (!this.typed()) this.clear();
        });
      },
      { injector },
    );
    effect(() => this.formDraft.keep(this.draft()), { injector });
  }

  private restore(draft: Draft | null) {
    if (!draft) return;
    const people = this.people();
    const place = (id: RecordId) => samePlace(id, draft.people[0], people);
    this.newId.set(draft.id);
    this.amountText.set(draft.amountText);
    this.category.set(draft.category);
    this.note.set(draft.note);
    this.typedOn.set(draft.typedOn);
    this.chosenDate.set(draft.date);
    this.chosenPayer.set(
      draft.payer === null ? null : { id: place(draft.payer) },
    );
    this.exact.set(draft.exact);
    this.chosenShare.set(
      draft.share && { ...draft.share, id: place(draft.share.id) },
    );
    this.fixTotal();
  }

  protected shareText(id: RecordId): string {
    const chosen = this.chosenShare();
    return chosen?.id === id ? (chosen.text ?? '') : '';
  }

  /**
   * The share in effect, as a placeholder: typing then replaces it, whereas
   * WebKit drops a selection made on focus and types into the old number.
   */
  protected shareInEffect(id: RecordId): string {
    const share = (this.shares() ?? this.chosenShares())?.[id];
    return share === undefined ? '' : formatInput(share);
  }

  protected typeShare(id: RecordId, text: string) {
    this.chosenShare.set(
      text.trim() === ''
        ? null
        : { id, text, cents: parseCents(text), total: null },
    );
    this.fixTotal();
  }

  /**
   * Once the amount is entered, not while it is typed: a share typed first
   * would otherwise be meant for the 1 of 10.
   */
  protected fixTotal() {
    this.chosenShare.update((chosen) =>
      chosen?.total === null && this.shares()
        ? { ...chosen, total: this.amount() }
        : chosen,
    );
  }

  protected chooseSplit(exact: boolean) {
    if (exact === this.exact()) return;
    this.exact.set(exact);
    this.chosenShare.set(null);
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
        await this.ledger.addExpense(fields, this.newId());
        // Not left to the effect, which is gone if home was left meanwhile.
        this.formDraft.keep(null);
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
    this.newId.set(newId());
    this.amountText.set('');
    this.category.set(CATEGORIES[0].key);
    this.note.set('');
    this.chosenDate.set(null);
    this.typedOn.set(null);
    this.chosenPayer.set(null);
    this.chooseSplit(false);
  }
}

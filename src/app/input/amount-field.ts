import { Component, computed, input, model, signal } from '@angular/core';
import { formatMoney, parseCents, refusalOf } from '../ledger/money';
import { DoneKey } from './done-key';

/** An amount in euros as text, and why it is refused. */
@Component({
  selector: 'apezzi-amount-field',
  imports: [DoneKey],
  template: `
    <div class="control">
      <input
        apezziDoneKey
        class="input has-text-right"
        [class.is-large]="large()"
        [class.before-euro]="fixedEuro()"
        [class.is-danger]="refusal() !== null"
        type="text"
        inputmode="decimal"
        autocomplete="off"
        [attr.aria-label]="label()"
        [attr.aria-invalid]="refusal() !== null"
        [value]="text()"
        (input)="type($event.target.value)"
        (change)="left.set(true)"
        [attr.data-testid]="testId()"
      />
      @if (fixedEuro()) {
        <span
          class="euro has-text-grey-light"
          [class.is-size-4]="large()"
          aria-hidden="true"
          >€</span
        >
      }
    </div>
    @if (refusal(); as reason) {
      <p
        class="refusal has-text-danger has-text-centered mt-2"
        role="alert"
        data-testid="amount-refusal"
      >
        {{ reason }}
      </p>
    }
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: 0.75rem;
    }

    .before-euro {
      padding-right: 2em;
    }

    .euro {
      pointer-events: none;
      position: absolute;
      right: 0.75em;
      top: 50%;
      transform: translateY(-50%);
      z-index: 5;
    }

    .refusal {
      overflow-wrap: anywhere;
    }
  `,
})
export class AmountField {
  public readonly label = input.required<string>();
  public readonly testId = input.required<string>();
  public readonly text = model.required<string>();
  public readonly large = input(false);
  /** Refuses zero as well. */
  public readonly aboveZero = input(false);

  /** Zero is no mistake before that: 0.50 begins with it. */
  protected left = signal(false);

  /** Not beside a pasted one. */
  protected fixedEuro = computed(() => !this.text().includes('€'));

  protected refusal = computed(() => {
    const text = this.text();
    const zero =
      this.aboveZero() && this.left() && parseCents(text) === 0
        ? `> ${formatMoney(0)}`
        : null;
    return refusalOf(text) ?? zero;
  });

  protected type(text: string) {
    this.left.set(false);
    this.text.set(text);
  }
}

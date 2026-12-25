import { Component, computed, inject, input } from '@angular/core';
import { Ledger } from '../ledger/ledger';
import { SignedMoneyPipe } from '../ledger/signed-money-pipe';

/** `Robin +8.30 €` above `Sam −8.30 €`: who is owed and who owes. */
@Component({
  selector: 'apezzi-standing',
  imports: [SignedMoneyPipe],
  template: `
    @for (row of rows(); track row.id) {
      <span class="name">{{ row.name }}</span>
      <span
        class="has-text-right"
        [class.has-text-success]="row.cents > 0"
        [class.has-text-danger]="row.cents < 0"
        >{{ row.cents | signedMoney }}</span
      >
    }
  `,
  styles: `
    :host {
      column-gap: 0.75rem;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class Standing {
  private people = inject(Ledger).people;

  /** What the other person owes me, in cents; negative if I owe. */
  public readonly balance = input.required<number>();

  protected rows = computed(() => {
    const people = this.people();
    if (!people) return [];
    const { me, other } = people;
    return [
      { id: me.id, name: me.current.name, cents: this.balance() },
      { id: other.id, name: other.current.name, cents: -this.balance() },
    ];
  });
}

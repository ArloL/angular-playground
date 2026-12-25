import { Component, computed, inject, input } from '@angular/core';
import { Ledger } from '../ledger/ledger';
import { RecordId } from '../ledger/records';

/** `Sam → Robin`: who owes, or pays, whom. */
@Component({
  selector: 'apezzi-transfer',
  template: `
    @if (names(); as names) {
      <span class="name">{{ names.from }}</span>
      <span class="icon" role="img" [attr.aria-label]="label()">
        <i class="fa-solid fa-arrow-right"></i>
      </span>
      <span class="name">{{ names.to }}</span>
    }
  `,
  styles: `
    :host {
      align-items: center;
      display: inline-flex;
      gap: 0.25rem;
      max-width: 100%;
    }

    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .icon {
      flex-shrink: 0;
    }
  `,
})
export class Transfer {
  private people = inject(Ledger).people;

  public readonly from = input.required<RecordId>();
  public readonly label = input('pays');

  protected names = computed(() => {
    const people = this.people();
    if (!people) return null;
    const me = people.me.current.name;
    const other = people.other.current.name;
    return this.from() === people.me.id
      ? { from: me, to: other }
      : { from: other, to: me };
  });
}

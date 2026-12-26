import { Component, computed, inject, signal } from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { DoneKey } from '../input/done-key';
import { Ledger } from '../ledger/ledger';

/** The two names and which of them is me: at the first start and to change. */
@Component({
  selector: 'apezzi-people-form',
  imports: [DoneKey, SaveError],
  templateUrl: './people-form.html',
  styles: `
    .refusal {
      overflow-wrap: anywhere;
    }
  `,
})
export class PeopleForm {
  private ledger = inject(Ledger);

  protected indices = [0, 1] as const;
  /** Null until typed in, so that a name changed elsewhere shows. */
  private typed = signal<readonly [string | null, string | null]>([null, null]);
  protected names = computed<readonly [string, string]>(() => {
    const people = this.ledger.people();
    const [first, second] = this.typed();
    return [
      first ?? people?.me.current.name ?? '',
      second ?? people?.other.current.name ?? '',
    ];
  });
  protected me = signal<0 | 1>(0);
  protected saving = signal(false);
  protected failed = signal(false);

  private trimmed = computed<[string, string]>(() => {
    const [first, second] = this.names();
    return [first.trim(), second.trim()];
  });
  /** The name, if both have the same one. */
  protected same = computed(() => {
    const [first, second] = this.trimmed();
    return first === second ? first : '';
  });
  /** Two different names, and something to change. */
  protected savable = computed(() => {
    const [first, second] = this.trimmed();
    if (first === '' || second === '' || this.same()) return false;
    const people = this.ledger.people();
    return (
      this.me() !== 0 ||
      first !== people?.me.current.name ||
      second !== people?.other.current.name
    );
  });

  protected rename(index: 0 | 1, name: string) {
    this.typed.update(([first, second]) =>
      index === 0 ? [name, second] : [first, name],
    );
  }

  protected async save() {
    if (!this.savable() || this.saving()) return;
    this.saving.set(true);
    this.failed.set(false);
    try {
      await this.ledger.savePeople(
        this.trimmed(),
        this.me(),
        this.ledger.people(),
      );
      // The ledger lists me first from now on.
      this.typed.set([null, null]);
      this.me.set(0);
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.saving.set(false);
    }
  }
}

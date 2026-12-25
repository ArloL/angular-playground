import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { Ledger } from '../ledger/ledger';

/** The two names and which of them is me: at the first start and to change. */
@Component({
  selector: 'apezzi-people-form',
  imports: [SaveError],
  templateUrl: './people-form.html',
})
export class PeopleForm implements OnInit {
  private ledger = inject(Ledger);

  protected indices = [0, 1] as const;
  protected names = signal<readonly [string, string]>(['', '']);
  protected me = signal<0 | 1>(0);
  protected saving = signal(false);
  protected failed = signal(false);

  private trimmed = computed<[string, string]>(() => {
    const [first, second] = this.names();
    return [first.trim(), second.trim()];
  });
  /** Two different names, and something to change. */
  protected savable = computed(() => {
    const [first, second] = this.trimmed();
    if (first === '' || second === '' || first === second) return false;
    const people = this.ledger.people();
    return (
      this.me() !== 0 ||
      first !== people?.me.current.name ||
      second !== people?.other.current.name
    );
  });

  public ngOnInit() {
    const people = this.ledger.people();
    if (people) {
      this.names.set([people.me.current.name, people.other.current.name]);
    }
  }

  protected rename(index: 0 | 1, name: string) {
    this.names.update(([first, second]) =>
      index === 0 ? [name, second] : [first, name],
    );
  }

  protected async save(event: Event) {
    event.preventDefault();
    if (!this.savable() || this.saving()) return;
    this.saving.set(true);
    this.failed.set(false);
    try {
      await this.ledger.savePeople(this.trimmed(), this.me());
      // The ledger lists me first from now on.
      this.ngOnInit();
      this.me.set(0);
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.saving.set(false);
    }
  }
}

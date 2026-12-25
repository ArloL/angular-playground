import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { DoneKey } from '../input/done-key';
import { Ledger, People } from '../ledger/ledger';

/** The two names and which of them is me: at the first start and to change. */
@Component({
  selector: 'apezzi-people-form',
  imports: [DoneKey, SaveError],
  templateUrl: './people-form.html',
})
export class PeopleForm implements OnInit {
  private ledger = inject(Ledger);

  protected indices = [0, 1] as const;
  protected names = signal<readonly [string, string]>(['', '']);
  protected me = signal<0 | 1>(0);
  protected saving = signal(false);
  protected failed = signal(false);

  /** The people as this form was filled from them. */
  private before: People | null = null;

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
    this.before = people;
    if (people) {
      this.names.set([people.me.current.name, people.other.current.name]);
    }
  }

  protected rename(index: 0 | 1, name: string) {
    this.names.update(([first, second]) =>
      index === 0 ? [name, second] : [first, name],
    );
  }

  protected async save() {
    if (!this.savable() || this.saving()) return;
    this.saving.set(true);
    this.failed.set(false);
    try {
      await this.ledger.savePeople(this.trimmed(), this.me(), this.before);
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

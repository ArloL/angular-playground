import { linkedSignal, WritableSignal } from '@angular/core';
import { People } from './ledger';
import { RecordId } from './records';

/**
 * A choice that has to do with one of the two people. Joining in another window
 * replaces them; the choice then moves to who takes the same place, me or the
 * other, as this phone still belongs to the same person.
 */
export function chosenPerson<T extends { readonly id: RecordId }>(
  people: () => People,
): WritableSignal<T | null> {
  return linkedSignal<People, T | null>({
    source: people,
    computation: (now, previous) => {
      const choice = previous?.value;
      if (!choice) return null;
      if ([now.me.id, now.other.id].includes(choice.id)) return choice;
      const wasMe = choice.id === previous.source.me.id;
      return { ...choice, id: wasMe ? now.me.id : now.other.id };
    },
  });
}

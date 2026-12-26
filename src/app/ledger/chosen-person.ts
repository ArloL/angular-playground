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
      return {
        ...choice,
        id: samePlace(choice.id, previous.source.me.id, now),
      };
    },
  });
}

/** Who has the place now that `id` had when I was `me`. */
export function samePlace(id: RecordId, me: RecordId, now: People): RecordId {
  if (id === now.me.id || id === now.other.id) return id;
  return id === me ? now.me.id : now.other.id;
}

import { Injectable } from '@angular/core';
import { PlainDate } from '../ledger/plain-date';
import { RecordId } from '../ledger/records';

export interface ChosenShare {
  readonly id: RecordId;
  /** Null as stored. */
  readonly text: string | null;
  readonly cents: number | null;
  /** Null until an amount it fits into has been entered. */
  readonly total: number | null;
}

/** What was typed on home. Kept as JSON: with another shape, change `KEY`. */
export interface Draft {
  /** Of the expense it becomes: once that is stored, the draft is done. */
  readonly id: RecordId;
  /** Me and the other when it was typed; joining replaces both. */
  readonly people: readonly [RecordId, RecordId];
  readonly amountText: string;
  readonly category: string;
  readonly note: string;
  readonly typedOn: PlainDate | null;
  /** This and the payer are null until chosen. */
  readonly date: PlainDate | null;
  readonly payer: RecordId | null;
  readonly exact: boolean;
  readonly share: ChosenShare | null;
}

interface StoredDraft {
  readonly at: number;
  readonly draft: Draft;
}

const KEY = 'apezzi-draft-1-';
/** In `sessionStorage`: the key this window had before a reload. */
const OWN = 'apezzi-draft-key';

/**
 * The draft of the form on home, in `localStorage`, as iOS may drop the app
 * right after a key. Each window has its own, marked by a lock that ends with
 * the window; the next one to open takes over the latest left behind.
 */
@Injectable({ providedIn: 'root' })
export class FormDraft {
  private key = KEY + Math.random().toString(36).slice(2);
  private current: Draft | null = null;
  private claiming: Promise<void> | null = null;

  /** To wait for before the first `read`. Never rejects. */
  public claim(): Promise<void> {
    this.claiming ??= this.takeOver().catch(console.error);
    return this.claiming;
  }

  public read(): Draft | null {
    return this.current;
  }

  /** Null once it is saved or nothing is typed any more. */
  public keep(draft: Draft | null): void {
    this.current = draft;
    try {
      if (draft) {
        const stored: StoredDraft = { at: Date.now(), draft };
        localStorage.setItem(this.key, JSON.stringify(stored));
      } else {
        localStorage.removeItem(this.key);
      }
    } catch (error) {
      console.error(error); // Still there until the app is closed.
    }
  }

  private async takeOver(): Promise<void> {
    const own = sessionStorage.getItem(OWN);
    const left = Object.keys(localStorage)
      .filter((key) => key.startsWith(KEY))
      .map((key) => {
        const stored: StoredDraft = JSON.parse(localStorage.getItem(key)!);
        return { key, ...stored };
      })
      .sort(
        (a, b) => Number(b.key === own) - Number(a.key === own) || b.at - a.at,
      );
    for (const { key } of left) {
      if (await lock(key)) {
        this.key = key;
        sessionStorage.setItem(OWN, key);
        // Read again: its window may have typed or saved until just now.
        const text = localStorage.getItem(key);
        this.current = text ? (JSON.parse(text) as StoredDraft).draft : null;
        return;
      }
    }
    sessionStorage.setItem(OWN, this.key);
    await lock(this.key);
  }
}

/** Holds it until the window is gone; false if another window does. */
function lock(name: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    if (!navigator.locks) {
      resolve(true);
      return;
    }
    navigator.locks
      .request(name, { ifAvailable: true }, (held) => {
        resolve(held !== null);
        return held ? new Promise(() => undefined) : undefined;
      })
      .catch(reject);
  });
}

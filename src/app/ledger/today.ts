import { DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { PlainDate, toPlainDate } from './plain-date';

/** The current day, also after the app spent the night in the background. */
@Injectable({ providedIn: 'root' })
export class Today {
  private document = inject(DOCUMENT);
  private day = signal<PlainDate>(toPlainDate(new Date()));
  public readonly date = this.day.asReadonly();

  constructor() {
    this.document.addEventListener('visibilitychange', () => this.refresh());
  }

  public refresh(): PlainDate {
    this.day.set(toPlainDate(new Date()));
    return this.day();
  }
}

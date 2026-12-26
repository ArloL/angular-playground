import { ViewportScroller } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';

/** Back to home from an entry, to the place in the list that was left. */
@Injectable({ providedIn: 'root' })
export class WayHome {
  private router = inject(Router);
  private scroller = inject(ViewportScroller);
  private place: [number, number] = [0, 0];
  private returning = false;

  /** Home is about to be left. */
  public remember(): void {
    this.place = this.scroller.getScrollPosition();
  }

  public go(): void {
    this.returning = true;
    this.router.navigate(['/'], { replaceUrl: true, scroll: 'manual' });
  }

  /** Home has been rendered. */
  public arrive(): void {
    if (this.returning) {
      this.returning = false;
      this.scroller.scrollToPosition(this.place);
    }
  }
}

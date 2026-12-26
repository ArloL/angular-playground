import { Component, inject, input, signal } from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { Sharing } from './sharing';

/** Hands the private link to the share sheet, or copies it without one. */
@Component({
  selector: 'apezzi-share-link',
  imports: [SaveError],
  template: `
    @if (failed()) {
      <apezzi-save-error label="Could not share" />
    }
    <button
      type="button"
      class="button is-fullwidth"
      [class.is-primary]="main()"
      [class.is-loading]="busy()"
      [disabled]="busy()"
      [attr.aria-label]="
        copied() ? 'Link copied' : 'Share with the other phone'
      "
      (click)="share()"
      data-testid="share-button"
    >
      <span class="icon">
        <i
          [class]="
            copied() ? 'fa-solid fa-clipboard-check' : 'fa-solid fa-share-nodes'
          "
        ></i>
      </span>
    </button>
  `,
})
export class ShareLink {
  private sharing = inject(Sharing);

  /** Whether it is what to do here, rather than one thing among others. */
  public readonly main = input(false);

  protected busy = signal(false);
  protected copied = signal(false);
  protected failed = signal(false);

  protected async share() {
    if (this.busy()) return;
    this.busy.set(true);
    this.copied.set(false);
    this.failed.set(false);
    try {
      const url = await this.sharing.link();
      if (!(await this.toSheet(url))) {
        await navigator.clipboard.writeText(url);
        this.copied.set(true);
      }
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  /** False if there is no sheet or it refuses; closing it is fine. */
  private async toSheet(url: string): Promise<boolean> {
    if (!navigator.share) return false;
    try {
      await navigator.share({ url });
      return true;
    } catch (error) {
      return error instanceof DOMException && error.name === 'AbortError';
    }
  }
}

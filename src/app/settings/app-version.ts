import { Component, inject, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { AppUpdate } from './app-update';
import { formatBuild } from './format-build';

/** Which build this is, and whether there is a newer one. */
@Component({
  selector: 'apezzi-app-version',
  template: `
    <p class="has-text-grey-light is-size-7" data-testid="app-version">
      {{ build }}
    </p>
    @if (update.enabled) {
      @let ready = update.ready();
      <div class="check mt-2">
        <button
          type="button"
          class="button"
          [class.is-success]="ready"
          [class.is-loading]="busy()"
          [disabled]="busy()"
          [attr.aria-label]="
            ready ? 'Install the update' : 'Check for an update'
          "
          (click)="ready ? install() : check()"
          data-testid="update-button"
        >
          <span class="icon">
            <i
              [class]="
                ready ? 'fa-solid fa-circle-up' : 'fa-solid fa-arrows-rotate'
              "
            ></i>
          </span>
        </button>
        <span role="status" data-testid="update-result">
          @if (result() === 'failed') {
            <span
              class="icon has-text-danger"
              role="img"
              [attr.aria-label]="ready ? 'Update failed' : 'Check failed'"
            >
              <i class="fa-solid fa-plug-circle-xmark"></i>
            </span>
          } @else if (result() === 'current' && !ready) {
            <span
              class="icon has-text-success"
              role="img"
              aria-label="This is the newest version"
            >
              <i class="fa-solid fa-check"></i>
            </span>
          }
        </span>
      </div>
    }
  `,
  styles: `
    /* Beside the button, as what is below it may be off the screen. */
    .check {
      align-items: center;
      display: grid;
      gap: 0.75rem;
      grid-template-columns: 1fr auto 1fr;
      justify-items: start;
    }

    .button {
      grid-column: 2;
    }
  `,
})
export class AppVersion {
  protected update = inject(AppUpdate);
  protected build = formatBuild(environment.buildTimestamp);
  protected result = signal<'current' | 'failed' | null>(null);
  protected busy = signal(false);

  protected async check() {
    await this.run(async () => {
      await this.update.check();
      this.result.set('current');
    });
  }

  protected async install() {
    await this.run(() => this.update.install());
  }

  private async run(task: () => Promise<void>) {
    this.busy.set(true);
    this.result.set(null);
    try {
      await task();
    } catch (error) {
      console.error(error);
      this.result.set('failed');
    } finally {
      this.busy.set(false);
    }
  }
}

import { Component, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { environment } from '../../environments/environment';

/** Which build this is, and whether there is a newer one. */
@Component({
  selector: 'apezzi-app-version',
  template: `
    <p class="has-text-grey-light is-size-7">{{ buildTimestamp }}</p>
    @if (swUpdate.isEnabled) {
      <button
        type="button"
        class="button mt-2"
        [class.is-success]="available()"
        [class.is-danger]="failed()"
        [class.is-loading]="busy()"
        [disabled]="busy()"
        [attr.aria-label]="
          available()
            ? 'Install the update'
            : failed()
              ? 'Update check failed, try again'
              : 'Check for an update'
        "
        (click)="available() ? apply() : check()"
        data-testid="update-button"
      >
        <span class="icon">
          <i
            [class]="
              available()
                ? 'fa-solid fa-circle-up'
                : 'fa-solid fa-arrows-rotate'
            "
          ></i>
        </span>
      </button>
    }
  `,
})
export class AppVersion {
  protected swUpdate = inject(SwUpdate);
  protected buildTimestamp = environment.buildTimestamp;
  protected available = signal(false);
  protected failed = signal(false);
  protected busy = signal(false);

  protected async check() {
    await this.run(async () =>
      this.available.set(await this.swUpdate.checkForUpdate()),
    );
  }

  protected async apply() {
    await this.run(async () => {
      await this.swUpdate.activateUpdate();
      document.location.reload();
    });
  }

  private async run(task: () => Promise<void>) {
    this.busy.set(true);
    this.failed.set(false);
    try {
      await task();
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}

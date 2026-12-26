import { DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';

/**
 * Newer versions of the app. Created when the app starts: the service worker
 * also fetches one by itself, and says so only once.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdate {
  private swUpdate = inject(SwUpdate);
  private document = inject(DOCUMENT);

  public readonly enabled = this.swUpdate.isEnabled;
  private fetched = signal(false);
  /** One is here and waits for a reload. */
  public readonly ready = this.fetched.asReadonly();
  /** Answers of the server that there is nothing newer. */
  private denials = 0;

  constructor() {
    this.swUpdate.versionUpdates.subscribe(({ type }) => {
      if (type === 'VERSION_READY') {
        this.fetched.set(true);
      } else if (type === 'NO_NEW_VERSION_DETECTED') {
        this.denials++;
      }
    });
  }

  /**
   * Looks for a newer version, see `ready`. The worker answers `false` for a
   * failed check as well; only the event before it tells them apart.
   */
  public async check(): Promise<void> {
    const before = this.denials;
    const found = await this.swUpdate.checkForUpdate();
    if (found) {
      this.fetched.set(true);
    } else if (this.denials === before && !this.ready()) {
      throw new Error('the check for an update failed');
    }
  }

  public async install(): Promise<void> {
    await this.swUpdate.activateUpdate();
    this.document.location.reload();
  }
}

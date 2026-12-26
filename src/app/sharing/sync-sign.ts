import { Component, computed, inject } from '@angular/core';
import { SyncStatus } from '../sync/sync-client';
import { Sharing } from './sharing';

interface Sign {
  readonly icon: string;
  readonly label: string;
  readonly tone: string;
  readonly count?: number;
  /** Waiting won't help. */
  readonly stuck?: boolean;
}

/** Shows when changes wait or sync has stopped, and nothing otherwise. */
@Component({
  selector: 'apezzi-sync-sign',
  template: `
    <span role="status">
      @if (sign(); as sign) {
        <span [class]="sign.tone" data-testid="sync-sign">
          <span class="icon" role="img" [attr.aria-label]="sign.label">
            <i [class]="'fa-solid ' + sign.icon"></i>
          </span>
          @if (sign.count) {
            <span>{{ sign.count }}</span>
          }
        </span>
      }
    </span>
  `,
})
export class SyncSign {
  private status = inject(Sharing).status;

  protected sign = computed(() => {
    const status = this.status();
    return status && signOf(status);
  });
}

export function signOf({
  state,
  waiting,
  unsendable,
  held,
  unreadable,
}: SyncStatus): Sign | null {
  if (
    state === 'failed' ||
    state === 'notInSpace' ||
    unsendable > 0 ||
    unreadable > 0
  ) {
    return {
      icon: 'fa-triangle-exclamation',
      label: 'The phones do not match',
      tone: 'has-text-danger',
      stuck: true,
    };
  }
  if (held > 0) {
    return {
      icon: 'fa-circle-up',
      label: 'The other phone has a newer version of the app',
      tone: 'has-text-warning',
    };
  }
  // While it syncs, what was just entered waits for a moment only.
  if (state !== 'offline' && state !== 'unreachable') {
    return null;
  }
  return waiting > 0
    ? {
        icon: 'fa-cloud-arrow-up',
        label: 'Changes waiting for a connection',
        tone: 'has-text-warning',
        count: waiting,
      }
    : {
        icon: 'fa-plug-circle-xmark',
        label: 'No connection',
        tone: 'has-text-grey-light',
      };
}

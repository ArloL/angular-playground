import { Component, inject, signal } from '@angular/core';
import { SaveError } from '../confirm/save-error';
import { Ledger } from '../ledger/ledger';
import { Today } from '../ledger/today';
import { PeopleForm } from '../people/people-form';
import { InviteField } from '../sharing/invite-field';
import { ShareLink } from '../sharing/share-link';
import { Sharing } from '../sharing/sharing';
import { AppVersion } from './app-version';
import { exportFile } from './export-file';
import { OpeningForm } from './opening-form';

@Component({
  selector: 'apezzi-settings-view',
  imports: [
    AppVersion,
    InviteField,
    OpeningForm,
    PeopleForm,
    SaveError,
    ShareLink,
  ],
  templateUrl: './settings-view.html',
})
export class SettingsView {
  private ledger = inject(Ledger);
  private today = inject(Today);

  protected people = this.ledger.people;
  protected canShare = inject(Sharing).available;
  protected exportFailed = signal(false);

  protected async export() {
    this.exportFailed.set(false);
    try {
      await exportFile(
        new File(
          [this.ledger.export()],
          `apezzi-${this.today.refresh()}.json`,
          { type: 'application/json' },
        ),
      );
    } catch (error) {
      console.error(error);
      this.exportFailed.set(true);
    }
  }
}

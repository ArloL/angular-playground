import { Component, inject, signal } from '@angular/core';
import { DoneKey } from '../input/done-key';
import { Sharing } from './sharing';

/**
 * Takes a pasted invite. An app installed on an iPhone needs it: links open in
 * Safari, which keeps its data apart.
 */
@Component({
  selector: 'apezzi-invite-field',
  imports: [DoneKey],
  template: `
    <div class="field has-addons">
      <div class="control">
        <span class="button is-static" aria-hidden="true">
          <span class="icon"><i class="fa-solid fa-paste"></i></span>
        </span>
      </div>
      <div class="control is-expanded">
        <input
          #field
          apezziDoneKey
          class="input"
          [class.is-danger]="refused()"
          type="text"
          inputmode="url"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          aria-label="Paste the link from the other phone"
          [attr.aria-invalid]="refused()"
          placeholder="https://…"
          (input)="take(field)"
          data-testid="invite-input"
        />
      </div>
    </div>
  `,
})
export class InviteField {
  private sharing = inject(Sharing);

  protected refused = signal(false);

  protected take(field: HTMLInputElement) {
    const text = field.value;
    this.refused.set(text.trim() !== '' && !this.sharing.accept(text));
    if (!this.refused()) {
      field.value = '';
    }
  }
}

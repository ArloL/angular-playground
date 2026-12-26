import { Component, inject, signal } from '@angular/core';
import { DoneKey } from '../input/done-key';
import { Refusal, Sharing } from './sharing';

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
          [class.is-danger]="!!refusal()"
          type="text"
          inputmode="url"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          aria-label="Paste the link from the other phone"
          [attr.aria-invalid]="!!refusal()"
          placeholder="https://…"
          (input)="take(field)"
          data-testid="invite-input"
        />
      </div>
    </div>
    @if (refusal(); as reason) {
      <p
        class="refusal has-text-danger has-text-centered"
        role="alert"
        data-testid="invite-refusal"
      >
        <span class="icon" role="img" [attr.aria-label]="reason.label">
          <i [class]="'fa-solid ' + reason.icon"></i>
        </span>
        {{ reason.text }}
      </p>
    }
  `,
  styles: `
    .refusal {
      overflow-wrap: anywhere;
    }
  `,
})
export class InviteField {
  private sharing = inject(Sharing);

  protected refusal = signal<Refusal | null>(null);

  protected take(field: HTMLInputElement) {
    const text = field.value;
    const refused = text.trim() !== '' && !this.sharing.accept(text);
    this.refusal.set(refused ? this.sharing.refusalOf(text) : null);
    if (!refused) {
      field.value = '';
    }
  }
}

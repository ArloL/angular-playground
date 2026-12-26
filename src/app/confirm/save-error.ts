import { Component, input } from '@angular/core';

/** Says that something could not be stored; what was entered stays. */
@Component({
  selector: 'apezzi-save-error',
  template: `
    <p
      class="has-text-danger is-size-4 my-3 has-text-centered"
      role="alert"
      data-testid="save-error"
    >
      <span class="icon" role="img" [attr.aria-label]="label()">
        <i class="fa-solid fa-triangle-exclamation"></i>
      </span>
      <span class="icon" aria-hidden="true">
        <i class="fa-solid fa-floppy-disk"></i>
      </span>
    </p>
  `,
})
export class SaveError {
  public readonly label = input('Could not save');
}

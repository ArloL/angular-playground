import { Directive, ElementRef, inject } from '@angular/core';

/** Lets the keyboard's done key, or Enter, close the keyboard: only a button saves. */
@Directive({
  selector: 'input[apezziDoneKey]',
  host: { enterkeyhint: 'done', '(keydown.enter)': 'closeKeyboard()' },
})
export class DoneKey {
  private input = inject<ElementRef<HTMLInputElement>>(ElementRef);

  protected closeKeyboard() {
    this.input.nativeElement.blur();
  }
}

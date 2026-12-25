import {
  afterNextRender,
  Component,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { SaveError } from './save-error';

/** Asks before an action, and stays open with an error if it fails. */
@Component({
  selector: 'apezzi-confirm-dialog',
  imports: [SaveError],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.scss',
})
export class ConfirmDialog {
  public readonly label = input.required<string>();
  public readonly icon = input.required<string>();
  public readonly tone = input<'is-primary' | 'is-danger'>('is-primary');
  public readonly action = input.required<() => Promise<void>>();
  public readonly done = output<void>();
  public readonly dismissed = output<void>();

  private readonly dialog =
    viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected busy = signal(false);
  protected failed = signal(false);

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  protected async confirm() {
    if (this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      await this.action()();
      this.done.emit();
    } catch (error) {
      console.error(error);
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}

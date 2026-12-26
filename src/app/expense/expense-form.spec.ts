import 'fake-indexeddb/auto';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { People } from '../ledger/ledger';
import { ExpenseForm } from './expense-form';

const people: People = {
  me: { id: 'r', current: { format: 1, kind: 'person', name: 'Robin' } },
  other: { id: 's', current: { format: 1, kind: 'person', name: 'Sam' } },
};

describe('ExpenseForm', () => {
  let fixture: ComponentFixture<ExpenseForm>;

  beforeEach(async () => {
    fixture = TestBed.createComponent(ExpenseForm);
    fixture.componentRef.setInput('people', people);
    await fixture.whenStable();
    find('split-exact-button')!.click();
    await fixture.whenStable();
  });

  function find<T extends HTMLElement>(testId: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(
      `[data-testid="${testId}"]`,
    );
  }

  /** Key by key, as the total passes through other numbers. */
  async function type(testId: string, text: string) {
    const field = find<HTMLInputElement>(testId)!;
    for (let length = 1; length <= text.length; length++) {
      field.value = text.slice(0, length);
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
  }

  const savable = () =>
    !find<HTMLButtonElement>('save-expense-button')!.disabled;

  it('takes a share typed before the amount', async () => {
    await type('share-input', '4');
    await type('amount-input', '10');
    expect(savable()).toBe(true);
    expect(find('shares-outdated')).toBeNull();

    // From here on it was meant for 10.00.
    await type('amount-input', '20');
    expect(savable()).toBe(false);
    expect(find('shares-outdated')).not.toBeNull();
  });

  it('says that a share is larger than the amount, until it fits', async () => {
    await type('amount-input', '10');
    await type('share-input', '12');
    expect(savable()).toBe(false);
    expect(find('share-too-large')!.textContent).toMatch(/12\.00.*>.*10\.00/s);

    await type('amount-input', '20');
    expect(savable()).toBe(true);
    expect(find('share-too-large')).toBeNull();
  });
});

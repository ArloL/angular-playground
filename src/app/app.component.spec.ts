import 'fake-indexeddb/auto';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  withComponentInputBinding,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { IDBFactory } from 'fake-indexeddb';
import { AppComponent } from './app.component';
import { routes } from './app.routes';
import { Ledger } from './ledger/ledger';

function failWrites() {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
}

describe('AppComponent', () => {
  let fixture: ComponentFixture<AppComponent>;

  function all<T extends HTMLElement>(testId: string): T[] {
    return [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<T>(
        `[data-testid="${testId}"]`,
      ),
    ];
  }

  async function type(testId: string, text: string, index = 0) {
    const input = all<HTMLInputElement>(testId)[index];
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function click(testId: string, index = 0) {
    all(testId)[index].click();
    await settled();
  }

  /** IndexedDB answers in tasks that Angular does not wait for. */
  async function settled() {
    await new Promise((resolve) => setTimeout(resolve, 30));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    globalThis.indexedDB = new IDBFactory();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideServiceWorker('', { enabled: false }),
      ],
    });
    fixture = TestBed.createComponent(AppComponent);
    TestBed.inject(Router).initialNavigation();
    // Longer than `settled` on a busy machine.
    const ledger = TestBed.inject(Ledger);
    await vi.waitUntil(() => ledger.state() === 'ready');
    await settled();
  });

  afterEach(() => vi.restoreAllMocks());

  async function enterNames() {
    await type('name-input', 'Robin');
    await type('name-input', 'Sam', 1);
    await click('save-people-button');
  }

  it('asks for two different names first', async () => {
    const save = () => all<HTMLButtonElement>('save-people-button')[0];
    expect(save().disabled).toBe(true);
    await type('name-input', 'Robin');
    await type('name-input', ' Robin ', 1);
    expect(save().disabled).toBe(true);
    expect(all('same-names')[0].textContent).toMatch(/Robin = Robin/);
    await type('name-input', 'Sam', 1);
    expect(all('same-names').length).toBe(0);
    await click('me-button', 1);
    await click('save-people-button');
    expect(all('amount-input').length).toBe(1);
    expect(TestBed.inject(Ledger).people()?.me.current.name).toBe('Sam');
  });

  it('marks me with a person, not with a phone', async () => {
    const signs = () =>
      all('me-button').map((button) => button.querySelector('i')!.className);
    expect(signs()).toEqual(['fa-solid fa-user-check', 'fa-solid fa-user']);
    await click('me-button', 1);
    expect(signs()).toEqual(['fa-solid fa-user', 'fa-solid fa-user-check']);
  });

  it('keeps the names when they cannot be saved', async () => {
    const put = failWrites();
    await enterNames();
    expect(all('save-error').length).toBe(1);
    expect(all('save-error')[0].classList).not.toContain('notification');
    expect(all<HTMLInputElement>('name-input')[1].value).toBe('Sam');
    put.mockRestore();
    await click('save-people-button');
    expect(all('amount-input').length).toBe(1);
  });

  it('adds an expense and clears the form', async () => {
    await enterNames();
    await type('amount-input', '10,01');
    await click('save-expense-button');
    const ledger = TestBed.inject(Ledger);
    const { me, other } = ledger.people()!;
    expect(ledger.entries()[0].current).toMatchObject({
      shares: { [me.id]: 501, [other.id]: 500 },
      payer: me.id,
    });
    expect(all<HTMLInputElement>('amount-input')[0].value).toBe('');
    expect(all('expense-link').length).toBe(1);
  });

  it('shows a failed save and keeps what was entered', async () => {
    await enterNames();
    await type('amount-input', '12.50');
    await type('note-input', 'Cinema');
    const put = failWrites();
    await click('save-expense-button');
    expect(all('save-error').length).toBe(1);
    expect(all<HTMLInputElement>('amount-input')[0].value).toBe('12.50');
    expect(all<HTMLInputElement>('note-input')[0].value).toBe('Cinema');
    expect(all('expense-link').length).toBe(0);

    put.mockRestore();
    await click('save-expense-button');
    expect(all('save-error').length).toBe(0);
    expect(all('expense-link').length).toBe(1);
  });

  it('fills the other share so that both add up', async () => {
    await enterNames();
    await type('amount-input', '20');
    await click('split-exact-button');
    const shares = () =>
      all<HTMLInputElement>('share-input').map(
        ({ value, placeholder }) => value || placeholder,
      );
    expect(shares()).toEqual(['10.00', '10.00']);
    await type('share-input', '3,50');
    expect(shares()).toEqual(['3,50', '16.50']);
    await type('share-input', '20', 1);
    expect(shares()).toEqual(['0.00', '20']);
    await click('split-exact-button');
    expect(shares()).toEqual(['0.00', '20']);

    const save = () => all<HTMLButtonElement>('save-expense-button')[0];
    await type('amount-input', '25');
    await type('share-input', '25.01', 1);
    expect(save().disabled).toBe(true);
    await type('share-input', '25', 1);
    await click('save-expense-button');
    expect(TestBed.inject(Ledger).balance()).toBe(2500);
  });

  it('asks for the shares again when the total changes', async () => {
    await enterNames();
    await type('amount-input', '60');
    await click('split-exact-button');
    await type('share-input', '12');
    await click('save-expense-button');
    await click('expense-link');

    const save = () => all<HTMLButtonElement>('save-expense-button')[0];
    const shares = () =>
      all<HTMLInputElement>('share-input').map(
        ({ value, placeholder }) => value || placeholder,
      );
    expect(shares()).toEqual(['12.00', '48.00']);
    await type('amount-input', '70');
    expect(shares()).toEqual(['12.00', '48.00']);
    expect(all('shares-outdated')[0].textContent).toContain('70.00');
    expect(save().disabled).toBe(true);

    await type('share-input', '22');
    expect(shares()).toEqual(['22', '48.00']);
    expect(all('shares-outdated').length).toBe(0);
    await click('save-expense-button');
    expect(TestBed.inject(Ledger).balance()).toBe(4800);
  });

  it('keeps an open form when its expense is deleted elsewhere', async () => {
    await enterNames();
    await type('amount-input', '60');
    await click('save-expense-button');
    await click('expense-link');
    await type('note-input', 'Cinema');
    const ledger = TestBed.inject(Ledger);
    await ledger.delete(ledger.entries()[0]);
    await settled();
    expect(all<HTMLInputElement>('note-input')[0].value).toBe('Cinema');
    expect(all('expense-gone').length).toBe(1);
    expect(all('expense-gone')[0].classList).not.toContain('notification');
    expect(all<HTMLButtonElement>('save-expense-button')[0].disabled).toBe(
      true,
    );
  });

  it('goes back to the halves when a typed share is cleared', async () => {
    await enterNames();
    await type('amount-input', '20');
    await click('split-exact-button');
    await type('share-input', '3');
    await type('share-input', '');
    const [mine, theirs] = all<HTMLInputElement>('share-input');
    expect([mine.placeholder, theirs.placeholder]).toEqual(['10.00', '10.00']);
  });

  it('brings the date back when it is cleared', async () => {
    await enterNames();
    const [date] = all<HTMLInputElement>('date-input');
    const today = date.value;
    date.value = '';
    date.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    expect(date.value).toBe(today);
  });

  it('refuses amounts of zero and unclear ones', async () => {
    await enterNames();
    for (const text of ['', '0', '1.234', 'x']) {
      await type('amount-input', text);
      expect(all<HTMLButtonElement>('save-expense-button')[0].disabled).toBe(
        true,
      );
    }
  });

  it('says why an amount is refused', async () => {
    await enterNames();
    const reason = () => all('amount-refusal')[0]?.textContent?.trim();
    await type('amount-input', '1.234');
    expect(reason()).toMatch(/1\.23.*\/.*1,234\.00/);
    // Could still become 0.50, until the field is left.
    await type('amount-input', '0');
    expect(reason()).toBeUndefined();
    all('amount-input')[0].dispatchEvent(
      new Event('change', { bubbles: true }),
    );
    await fixture.whenStable();
    expect(reason()).toMatch(/^> 0\.00/);
    await type('amount-input', '12.40 €');
    expect(reason()).toBeUndefined();
    expect(all<HTMLButtonElement>('save-expense-button')[0].disabled).toBe(
      false,
    );

    await click('split-exact-button');
    await type('share-input', '1.234');
    expect(all('share-refusal')[0].textContent).toContain('1,234.00');
  });

  it('drops the draft of an expense that is saved after leaving', async () => {
    await enterNames();
    await type('amount-input', '12.50');
    all('save-expense-button')[0].click();
    await click('nav-settings');
    await click('nav-home');
    expect(all('expense-link').length).toBe(1);
    expect(all<HTMLInputElement>('amount-input')[0].value).toBe('');
  });

  it('keeps the draft when saving fails', async () => {
    await enterNames();
    await type('amount-input', '12.50');
    const put = failWrites();
    await click('save-expense-button');
    put.mockRestore();
    await click('nav-settings');
    await click('nav-home');
    expect(all<HTMLInputElement>('amount-input')[0].value).toBe('12.50');
  });

  it('keeps no draft of an untouched form, nor of an edit', async () => {
    await enterNames();
    expect(localStorage.length).toBe(0);
    await type('amount-input', '1');
    expect(localStorage.length).toBe(1);
    await type('amount-input', '');
    await click('payer-button', 1);
    await click('payer-button', 0);
    expect(localStorage.length).toBe(0);

    await type('amount-input', '10');
    await click('save-expense-button');
    await click('expense-link');
    await type('note-input', 'Bread');
    expect(localStorage.length).toBe(0);
    await click('nav-home');
    expect(all<HTMLInputElement>('note-input')[0].value).toBe('');
  });
});

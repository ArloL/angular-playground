import 'fake-indexeddb/auto';
import { Injector } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  provideRouter,
  Router,
  withComponentInputBinding,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { IDBFactory } from 'fake-indexeddb';
import { AppComponent } from '../app.component';
import { routes } from '../app.routes';
import { Ledger } from '../ledger/ledger';
import { LedgerDatabase } from '../ledger/ledger-database';
import { createInvite, Invite, inviteLink, parseInvite } from '../sync/invite';
import { SyncStatus } from '../sync/sync-client';
import { FakeServer } from '../sync/testing/fake-server';
import { SharedLedger } from './shared-ledger';
import { Sharing } from './sharing';
import { signOf } from './sync-sign';

/** A phone: its own database, and the app started on it. */
class Phone {
  private readonly database = new IDBFactory();
  private fixture!: ComponentFixture<AppComponent>;

  /** Only one phone runs at a time; the database is what stays of the others. */
  public async start(): Promise<void> {
    globalThis.indexedDB = this.database;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideServiceWorker('', { enabled: false }),
      ],
    });
    this.fixture = TestBed.createComponent(AppComponent);
    await this.settled();
  }

  public get ledger(): Ledger {
    return TestBed.inject(Ledger);
  }

  public get sharing(): Sharing {
    return TestBed.inject(Sharing);
  }

  public all<T extends HTMLElement>(testId: string): T[] {
    return [
      ...(this.fixture.nativeElement as HTMLElement).querySelectorAll<T>(
        `[data-testid="${testId}"]`,
      ),
    ];
  }

  public count(selector: string): number {
    const page = this.fixture.nativeElement as HTMLElement;
    return page.querySelectorAll(selector).length;
  }

  public async click(testId: string, index = 0) {
    this.all(testId)[index].click();
    await this.settled();
  }

  public async fill(testId: string, text: string, index = 0) {
    const field = this.all<HTMLInputElement>(testId)[index];
    field.value = text;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await this.settled();
  }

  public async paste(text: string) {
    await this.fill('invite-input', text);
  }

  /** What a second window of the same browser does. */
  public async inOtherWindow(work: (ledger: Ledger) => Promise<void>) {
    const other = Injector.create({
      providers: [{ provide: Ledger }, { provide: LedgerDatabase }],
      parent: TestBed.inject(Injector),
    });
    const ledger = other.get(Ledger);
    await ledger.load();
    await work(ledger);
    await this.settled();
    other.destroy();
  }

  /** Keys, requests and IndexedDB answer in tasks Angular does not wait for. */
  public async settled() {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await this.fixture.whenStable();
  }

  public async addExpense(cents: number) {
    const { me, other } = this.ledger.people()!;
    await this.ledger.addExpense({
      shares: { [me.id]: cents, [other.id]: cents },
      category: 'dining',
      note: 'Dinner',
      date: '2026-03-01',
      payer: me.id,
    });
  }
}

describe('Sharing', () => {
  let server: FakeServer;

  beforeEach(() => {
    localStorage.clear();
    server = new FakeServer();
    vi.stubGlobal('fetch', server.fetch);
  });

  afterEach(() => vi.unstubAllGlobals());

  async function sharedByRobin(): Promise<string> {
    const phone = new Phone();
    await phone.start();
    await phone.ledger.savePeople(['Robin', 'Sam'], 0);
    await phone.ledger.saveOpening({
      debtor: phone.ledger.people()!.other.id,
      amount: 2000,
    });
    await phone.addExpense(500);
    const link = await phone.sharing.link();
    await phone.settled();
    expect(phone.sharing.status()?.state).toBe('synced');
    return link;
  }

  it('gives the other phone everything but who I am', async () => {
    const link = await sharedByRobin();
    const phone = new Phone();
    await phone.start();
    await phone.paste(link);
    expect(phone.all('join-as-button').length).toBe(2);
    const sam = phone
      .all('join-as-button')
      .findIndex((button) => button.textContent?.includes('Sam'));
    await phone.click('join-as-button', sam);

    expect(phone.all('join-view').length).toBe(0);
    expect(phone.ledger.people()!.me.current.name).toBe('Sam');
    expect(phone.ledger.balance()).toBe(-2500);

    await phone.start();
    expect(phone.ledger.balance()).toBe(-2500);
    expect(phone.sharing.status()?.state).toBe('synced');
  });

  it('keeps a typed expense over joining, for the same places', async () => {
    const link = await sharedByRobin();
    const phone = new Phone();
    await phone.start();
    await phone.ledger.savePeople(['Sam', 'Robin'], 0);
    await phone.settled();
    await phone.click('nav-settings');
    await phone.click('nav-home');
    await phone.fill('amount-input', '30');
    await phone.click('payer-button', 1);
    await phone.click('split-exact-button');
    await phone.fill('share-input', '12', 1);
    await phone.click('nav-settings');
    await phone.paste(link);
    const sam = phone
      .all('join-as-button')
      .findIndex((button) => button.textContent?.includes('Sam'));
    await phone.click('join-as-button', sam);

    const [me, robin] = phone.all('payer-button');
    expect(me.textContent).toContain('Sam');
    expect(robin.getAttribute('aria-pressed')).toBe('true');
    expect(phone.all<HTMLInputElement>('share-input')[1].value).toBe('12');
    await phone.click('save-expense-button');
    // Sam owed 25.00 before and now 18.00 more.
    expect(phone.ledger.balance()).toBe(-4300);
  });

  it('asks before it replaces expenses, and leaves none behind', async () => {
    const link = await sharedByRobin();
    const phone = new Phone();
    await phone.start();
    await phone.ledger.savePeople(['Kim', 'Lou'], 0);
    await phone.addExpense(100);
    await phone.addExpense(100);
    phone.sharing.accept(link);
    await phone.settled();
    await phone.click('join-as-button');
    expect(phone.all('replaced')[0].textContent).toContain('2');
    expect(phone.all('replacement')[0].textContent).toContain('1');
    expect(phone.ledger.entries().length).toBe(2);
    const [confirm] = phone.all('confirm-button');
    expect(confirm.querySelector('.fa-link')).not.toBeNull();

    await phone.click('confirm-button');
    expect(phone.ledger.entries().length).toBe(1);
    const { rows } = await TestBed.inject(LedgerDatabase).read();
    expect(rows.map(({ current }) => current.kind).sort()).toEqual([
      'expense',
      'opening',
      'person',
      'person',
    ]);
    expect(server.rows(parseInvite(link)!.space).size).toBe(4);
  });

  it('changes nothing when joining is cancelled', async () => {
    const link = await sharedByRobin();
    const phone = new Phone();
    await phone.start();
    await phone.paste(link);
    await phone.click('leave-button');
    expect(phone.ledger.people()).toBeNull();
    expect(phone.ledger.invite()).toBeNull();
  });

  describe('when both phones have shared', () => {
    const [lower, higher] = ['A', 'z'].map((start) => {
      const server = new URL('sync.php', document.baseURI).href;
      const invite = createInvite(server);
      return { ...invite, space: start + invite.space.slice(1) };
    });

    /** Shared before it was closed; then the link to `other` arrives. */
    async function sharer(own: Invite, other: Invite) {
      const phone = new Phone();
      await phone.start();
      await phone.ledger.savePeople(['Robin', 'Sam'], 0);
      await phone.ledger.share(own);
      await phone.settled();
      await phone.start();
      phone.sharing.open(inviteLink(document.baseURI, other));
      await phone.settled();
      return phone;
    }

    it('sends both to the same ledger', async () => {
      const first = await sharer(lower, higher);
      expect(first.all('crossed').length).toBe(1);
      expect(first.all('join-as-button').length).toBe(0);
      await first.click('leave-button');
      expect(first.ledger.invite()?.space).toBe(lower.space);

      const second = await sharer(higher, lower);
      expect(second.all('crossed').length).toBe(0);
      await second.click('join-as-button');
      expect(second.ledger.invite()?.space).toBe(lower.space);
    });

    it('says so without a connection as well', async () => {
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
      const phone = await sharer(lower, higher);
      expect(phone.all('crossed').length).toBe(1);
      const [share] = phone.all('share-button');
      expect(share.classList).toContain('is-primary');
      expect(phone.all('join-as-button').length).toBe(0);
    });
  });

  describe('in a window left open while another one joins', () => {
    async function joinElsewhere(phone: Phone, link: string) {
      const shared = new SharedLedger(parseInvite(link)!);
      await vi.waitUntil(() => shared.people());
      const me = shared.people()!.find((p) => p.current.name === 'Sam')!;
      await phone.inOtherWindow((ledger) =>
        ledger.join(shared.membership(me.id)),
      );
      shared.stop();
    }

    async function halfTyped() {
      const link = await sharedByRobin();
      const phone = new Phone();
      await phone.start();
      await phone.ledger.savePeople(['Sam', 'Robin'], 0);
      await TestBed.inject(Router).navigate(['/']);
      await phone.settled();
      return { link, phone };
    }

    it('keeps what was typed, for the people there are now', async () => {
      const { link, phone } = await halfTyped();
      await phone.fill('amount-input', '30');
      await phone.fill('note-input', 'Cheese');
      await phone.click('payer-button', 1);
      await phone.click('split-exact-button');
      await phone.fill('share-input', '10');
      await joinElsewhere(phone, link);

      const pressed = phone
        .all('payer-button')
        .map((button) => button.getAttribute('aria-pressed'));
      expect(pressed).toEqual(['false', 'true']);
      await phone.click('save-expense-button');
      const { me, other } = phone.ledger.people()!;
      expect(phone.ledger.entries()[0].current).toMatchObject({
        note: 'Cheese',
        payer: other.id,
        shares: { [me.id]: 1000, [other.id]: 2000 },
      });
    });

    it('keeps the chosen debtor of the starting balance', async () => {
      const { link, phone } = await halfTyped();
      await TestBed.inject(Router).navigate(['/settings']);
      await phone.settled();
      await phone.fill('opening-input', '7');
      await phone.click('debtor-button', 1);
      await joinElsewhere(phone, link);
      await phone.click('save-opening-button');
      expect(phone.ledger.opening()!.current.balance).toEqual({
        debtor: phone.ledger.people()!.other.id,
        amount: 700,
      });
    });

    it('refuses a payment between people who are gone', async () => {
      const { link, phone } = await halfTyped();
      await phone.addExpense(500);
      await phone.settled();
      await phone.click('settle-button');
      await joinElsewhere(phone, link);
      const before = phone.ledger.entries().length;
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await phone.click('confirm-button');
      expect(phone.ledger.entries().length).toBe(before);
      expect(phone.all('save-error').length).toBe(1);
    });
  });

  it('waits while nothing has been shared yet', async () => {
    const phone = new Phone();
    await phone.start();
    const server = new URL('sync.php', document.baseURI).href;
    await phone.paste(inviteLink(document.baseURI, createInvite(server)));
    expect(phone.all('join-as-button').length).toBe(0);
    expect(phone.all('join-trouble').length).toBe(1);
    expect(phone.count('progress')).toBe(1);
  });

  it('stops looking busy when the server refuses the link', async () => {
    const invite = parseInvite(await sharedByRobin())!;
    const { secret } = createInvite(invite.server);
    const phone = new Phone();
    await phone.start();
    await phone.paste(inviteLink(document.baseURI, { ...invite, secret }));
    expect(phone.all('join-trouble')[0].className).toContain('danger');
    expect(phone.count('progress')).toBe(0);
  });

  it('refuses an invite to another server', async () => {
    const phone = new Phone();
    await phone.start();
    const foreign = inviteLink(
      document.baseURI,
      createInvite('https://elsewhere.example/sync.php'),
    );
    await phone.paste(foreign);
    const [field] = phone.all<HTMLInputElement>('invite-input');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(phone.all('join-view').length).toBe(0);
    const reason = () => phone.all('invite-refusal')[0].textContent;
    expect(reason()).toContain('elsewhere.example/ ≠ ');
    await phone.paste(foreign.slice(0, -9));
    expect(reason()).toMatch(/\S+#join=…/);
    expect(reason()).not.toContain('≠');
    await phone.paste('nonsense');
    expect(reason()).toMatch(/≠ \S+#join=…/);
    await phone.paste('');
    expect(phone.all('invite-refusal').length).toBe(0);

    phone.sharing.open(foreign);
    await phone.settled();
    expect(phone.all('join-as-button').length).toBe(0);
    expect(phone.all('leave-button').length).toBe(1);
  });

  it('gives the same link again and keeps the secret out of the export', async () => {
    const link = await sharedByRobin();
    const phone = new Phone();
    await phone.start();
    await phone.paste(link);
    await phone.click('join-as-button');
    expect(parseInvite(await phone.sharing.link())).toEqual(parseInvite(link));
    const exported = phone.ledger.export();
    expect(exported).not.toContain(parseInvite(link)!.secret);
    expect(exported).not.toContain('secret');
  });

  it('counts one balance settled on both phones once', async () => {
    const link = await sharedByRobin();
    const phone = new Phone();
    await phone.start();
    await phone.paste(link);
    await phone.click('join-as-button');
    // Both see 25.00 open. The other settles first, and the news arrive late.
    const mine = phone.ledger.settlement()!;
    const { payer, receiver } = mine;
    await phone.ledger.transact(() => ({
      records: [
        {
          id: mine.id,
          kind: 'payment',
          format: 1,
          payer,
          receiver,
          amount: 2500,
          date: '2026-03-02',
          created: 1,
        },
      ],
      result: undefined,
    }));
    await phone.ledger.settle(mine, '2026-03-03');
    expect(phone.ledger.balance()).toBe(0);
    expect(phone.ledger.settlement()).toBeNull();

    await phone.addExpense(100);
    expect(phone.ledger.settlement()!.id).not.toBe(mine.id);
  });
});

describe('signOf', () => {
  const synced: SyncStatus = {
    state: 'synced',
    syncedAt: 1,
    waiting: 0,
    unsendable: 0,
    held: 0,
    unreadable: 0,
  };

  it('shows nothing while all is well', () => {
    expect(signOf(synced)).toBeNull();
    expect(signOf({ ...synced, state: 'idle' })).toBeNull();
    expect(signOf({ ...synced, waiting: 1 })).toBeNull();
  });

  it('shows what is wrong, the worst first', () => {
    const icon = (status: Partial<SyncStatus>) =>
      signOf({ ...synced, ...status })?.icon;
    expect(icon({ state: 'offline' })).toBe('fa-plug-circle-xmark');
    expect(icon({ state: 'unreachable', waiting: 2 })).toBe(
      'fa-cloud-arrow-up',
    );
    expect(icon({ held: 1 })).toBe('fa-circle-up');
    for (const bad of [
      { state: 'notInSpace' },
      { state: 'failed' },
      { unsendable: 1 },
      { unreadable: 1, state: 'offline' },
    ] as const) {
      expect(icon(bad)).toBe('fa-triangle-exclamation');
    }
  });
});

import 'fake-indexeddb/auto';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { IDBFactory } from 'fake-indexeddb';
import { AppComponent } from '../app.component';
import { Ledger } from '../ledger/ledger';
import { LedgerDatabase } from '../ledger/ledger-database';
import { createInvite, inviteLink, parseInvite } from '../sync/invite';
import { SyncStatus } from '../sync/sync-client';
import { FakeServer } from '../sync/testing/fake-server';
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
        provideRouter([]),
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

  public async click(testId: string, index = 0) {
    this.all(testId)[index].click();
    await this.settled();
  }

  public async paste(text: string) {
    const [field] = this.all<HTMLInputElement>('invite-input');
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await this.settled();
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

  it('waits while nothing has been shared yet', async () => {
    const phone = new Phone();
    await phone.start();
    const server = new URL('sync.php', document.baseURI).href;
    await phone.paste(inviteLink(document.baseURI, createInvite(server)));
    expect(phone.all('join-as-button').length).toBe(0);
    expect(phone.all('join-trouble').length).toBe(1);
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

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppUpdate } from './app-update';
import { AppVersion } from './app-version';
import { formatBuild } from './format-build';

describe('AppVersion', () => {
  const version = { hash: 'x' };
  let events: Subject<VersionEvent>;
  let answer: () => Promise<boolean>;
  let fixture: ComponentFixture<AppVersion>;

  beforeEach(() => {
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: {
            isEnabled: true,
            versionUpdates: events,
            checkForUpdate: () => answer(),
          },
        },
      ],
    });
    TestBed.inject(AppUpdate);
  });

  afterEach(() => vi.restoreAllMocks());

  function find(testId: string) {
    return (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="${testId}"]`,
    )!;
  }

  /** The settings are opened, and the button is pressed. */
  async function open(check: boolean) {
    fixture = TestBed.createComponent(AppVersion);
    await fixture.whenStable();
    if (check) {
      (find('update-button') as HTMLButtonElement).click();
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    }
    return [
      find('update-button').getAttribute('aria-label'),
      find('update-result')
        .querySelector('[aria-label]')
        ?.getAttribute('aria-label') ?? null,
    ];
  }

  it('says that it is up to date', async () => {
    answer = async () => {
      events.next({ type: 'NO_NEW_VERSION_DETECTED', version });
      return false;
    };
    expect(await open(true)).toEqual([
      'Check for an update',
      'This is the newest version',
    ]);
  });

  it('says that the check failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    answer = async () => false;
    expect(await open(true)).toEqual(['Check for an update', 'Check failed']);
  });

  it('offers an update it found', async () => {
    answer = async () => true;
    expect(await open(true)).toEqual(['Install the update', null]);
  });

  it('offers one that was fetched before the settings were opened', async () => {
    events.next({
      type: 'VERSION_READY',
      currentVersion: version,
      latestVersion: { hash: 'y' },
    });
    expect(await open(false)).toEqual(['Install the update', null]);
  });
});

describe('formatBuild', () => {
  it('uses the notation of the phone', () => {
    const noon = '2026-03-15T12:00:00.000Z';
    expect(formatBuild(noon, 'en-US')).toMatch(/^Mar 1[456], 2026, /);
    expect(formatBuild(noon, 'de')).toMatch(/^1[456]\.03\.2026, /);
  });
});

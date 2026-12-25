import { SyncScheduler } from './sync-scheduler';

class FakePage {
  public syncs = 0;
  public visible = true;
  private time = 0;
  private tasks = new Set<{ at: number; run: () => void }>();
  private listeners = new Set<() => void>();

  public readonly scheduler = new SyncScheduler(
    () => this.syncs++,
    (ms, run) => {
      const task = { at: this.time + ms, run };
      this.tasks.add(task);
      return () => this.tasks.delete(task);
    },
    {
      isVisible: () => this.visible,
      subscribe: (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      },
    },
  );

  public show(visible: boolean): void {
    this.visible = visible;
    this.listeners.forEach((listener) => listener());
  }

  /** Lets `ms` pass and returns how many syncs that brought. */
  public pass(ms: number): number {
    const before = this.syncs;
    for (const end = this.time + ms; this.time < end;) {
      this.time += 100;
      for (const task of [...this.tasks]) {
        if (task.at <= this.time) {
          this.tasks.delete(task);
          task.run();
        }
      }
    }
    return this.syncs - before;
  }
}

describe('SyncScheduler', () => {
  it('syncs on start and every 5 s', () => {
    const page = new FakePage();
    page.scheduler.start();
    expect(page.syncs).toBe(1);
    expect(page.pass(4_900)).toBe(0);
    expect(page.pass(100)).toBe(1);
    expect(page.pass(10_000)).toBe(2);
  });

  it('rests in the background and syncs on coming back', () => {
    const page = new FakePage();
    page.scheduler.start();
    page.show(false);
    expect(page.pass(60_000)).toBe(0);
    page.show(true);
    expect(page.syncs).toBe(2);
    expect(page.pass(5_000)).toBe(1);
  });

  it('syncs once, 1 s after the last change', () => {
    const page = new FakePage();
    page.scheduler.start();
    page.scheduler.changed();
    expect(page.pass(500)).toBe(0);
    page.scheduler.changed();
    expect(page.pass(900)).toBe(0);
    expect(page.pass(100)).toBe(1);
    expect(page.pass(2_000)).toBe(0);
  });

  it('sends a fresh change at once when the app goes away', () => {
    const page = new FakePage();
    page.scheduler.start();
    page.scheduler.changed();
    page.show(false);
    expect(page.syncs).toBe(2);
    expect(page.pass(60_000)).toBe(0);
  });

  it('does nothing before start or after stop', () => {
    const page = new FakePage();
    page.scheduler.changed();
    expect(page.pass(5_000)).toBe(0);
    page.scheduler.start();
    page.scheduler.changed();
    page.scheduler.stop();
    page.show(true);
    expect(page.pass(60_000)).toBe(0);
    expect(page.syncs).toBe(1);
  });
});

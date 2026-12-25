const POLL_MS = 5_000;
const CHANGE_MS = 1_000;

/** Runs `task` after `ms`; the result cancels it. */
export type Delay = (ms: number, task: () => void) => () => void;

export interface Visibility {
  isVisible(): boolean;
  /** The result ends the subscription. */
  subscribe(listener: () => void): () => void;
}

export const browserDelay: Delay = (ms, task) => {
  const timer = setTimeout(task, ms);
  return () => clearTimeout(timer);
};

export const pageVisibility: Visibility = {
  isVisible: () => document.visibilityState === 'visible',
  subscribe: (listener) => {
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
};

/**
 * Decides when to sync: on start, on coming to the foreground, every 5 s while
 * visible, and 1 s after the last change made here.
 */
export class SyncScheduler {
  private cancelPoll: (() => void) | null = null;
  private cancelChange: (() => void) | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly sync: () => void,
    private readonly delay: Delay = browserDelay,
    private readonly visibility: Visibility = pageVisibility,
  ) {}

  public start(): void {
    this.unsubscribe ??= this.visibility.subscribe(() => this.update());
    this.update();
  }

  public stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.clear();
  }

  /** After a change made on this device. */
  public changed(): void {
    if (!this.unsubscribe) {
      return;
    }
    this.cancelChange?.();
    this.cancelChange = this.delay(CHANGE_MS, () => {
      this.cancelChange = null;
      this.sync();
    });
  }

  private update(): void {
    // Timers may never fire in the background, so a fresh change goes now.
    const waiting = this.cancelChange !== null;
    this.clear();
    if (this.visibility.isVisible()) {
      this.poll();
    } else if (waiting) {
      this.sync();
    }
  }

  private poll(): void {
    this.sync();
    this.cancelPoll = this.delay(POLL_MS, () => this.poll());
  }

  private clear(): void {
    this.cancelPoll?.();
    this.cancelPoll = null;
    this.cancelChange?.();
    this.cancelChange = null;
  }
}

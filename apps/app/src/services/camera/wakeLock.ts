/**
 * Screen Wake Lock for hands-free capture (Part 17 case 8). A propped-up phone with a short auto-lock would
 * otherwise lock and suspend the page in the middle of a set. The lock is only a request: browsers release it
 * when the page is hidden, in some power-saving modes, or never grant it (older Safari, home-screen apps on
 * older iOS). Callers state whether they want the lock; this class requests it, notices system releases and
 * asks again when the page is visible. Every failure is swallowed and reported through `status`.
 */

export interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

export interface WakeLockApi {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

/** off: not wanted · held: granted · pending: requested · unavailable: unsupported, refused or released by the system */
export type WakeLockStatus = 'off' | 'pending' | 'held' | 'unavailable';

function browserWakeLock(): WakeLockApi | null {
  try {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock) return null;
    const api = navigator.wakeLock;
    return typeof api.request === 'function' ? { request: (type) => api.request(type) } : null;
  } catch {
    return null;
  }
}

function pageVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

export class ScreenWakeLock {
  private sentinel: WakeLockSentinelLike | null = null;
  private wanted = false;
  private requesting = false;
  /** The browser refused the lock: not asked again (phase changes call setWanted often) until the page is visible again. */
  private failed = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly api: WakeLockApi | null = browserWakeLock(),
    private readonly isVisible: () => boolean = pageVisible,
  ) {}

  /** The browser offers the Screen Wake Lock API at all. */
  get supported(): boolean {
    return !!this.api;
  }

  get status(): WakeLockStatus {
    if (!this.wanted) return 'off';
    if (this.sentinel && !this.sentinel.released) return 'held';
    if (!this.api || this.failed) return 'unavailable';
    return 'pending';
  }

  /** Notified whenever `status` may have changed. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Want (true) or no longer want (false) the screen to stay on. Safe to call repeatedly. */
  setWanted(wanted: boolean): void {
    if (wanted === this.wanted) {
      if (wanted) void this.ensure();
      return;
    }
    this.wanted = wanted;
    if (wanted) {
      void this.ensure();
    } else {
      this.drop();
    }
    this.notify();
  }

  /**
   * Call when the page becomes visible again: the browser released the lock while it was hidden. A remembered
   * refusal is forgotten here, so the lock is asked for once more.
   */
  handleVisible(): void {
    if (!this.isVisible()) return;
    if (this.failed) {
      this.failed = false;
      this.notify();
    }
    if (this.wanted) void this.ensure();
  }

  /** Release for good (teardown). */
  dispose(): void {
    this.wanted = false;
    this.drop();
    this.listeners.clear();
  }

  private async ensure(): Promise<void> {
    if (!this.api || !this.wanted || this.failed || this.requesting || !this.isVisible()) return;
    if (this.sentinel && !this.sentinel.released) return;
    this.requesting = true;
    try {
      const sentinel = await this.api.request('screen');
      if (!this.wanted) {
        void sentinel.release().catch(() => undefined);
        return;
      }
      this.sentinel = sentinel;
      this.failed = false;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.notify();
      });
    } catch {
      // NotAllowedError: hidden page, battery saver, permissions policy. Shown as "unavailable"; asked once more when
      // the page is visible again (handleVisible), not on every phase change.
      this.failed = true;
    } finally {
      this.requesting = false;
      this.notify();
    }
  }

  private drop(): void {
    const s = this.sentinel;
    this.sentinel = null;
    if (s && !s.released) void s.release().catch(() => undefined);
  }

  private notify(): void {
    for (const l of [...this.listeners]) l();
  }
}

import { describe, expect, it, vi } from 'vitest';
import { ScreenWakeLock, type WakeLockApi, type WakeLockSentinelLike } from './wakeLock';

class FakeSentinel implements WakeLockSentinelLike {
  released = false;
  private listeners: (() => void)[] = [];
  addEventListener(_type: 'release', listener: () => void): void {
    this.listeners.push(listener);
  }
  async release(): Promise<void> {
    if (this.released) return;
    this.released = true;
    for (const l of this.listeners) l();
  }
  /** what the browser does when the page is hidden */
  systemRelease(): void {
    void this.release();
  }
}

function fakeApi(opts: { fail?: boolean } = {}) {
  const sentinels: FakeSentinel[] = [];
  let fail = opts.fail ?? false;
  const api: WakeLockApi = {
    async request() {
      if (fail) throw Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });
      const s = new FakeSentinel();
      sentinels.push(s);
      return s;
    },
  };
  return { api, sentinels, setFail: (f: boolean) => (fail = f) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('ScreenWakeLock', () => {
  it('requests the lock when wanted and releases it when no longer wanted', async () => {
    const { api, sentinels } = fakeApi();
    const lock = new ScreenWakeLock(api, () => true);
    expect(lock.status).toBe('off');
    lock.setWanted(true);
    await flush();
    expect(sentinels).toHaveLength(1);
    expect(lock.status).toBe('held');
    lock.setWanted(true); // repeated calls do not stack requests
    await flush();
    expect(sentinels).toHaveLength(1);
    lock.setWanted(false);
    expect(sentinels[0]!.released).toBe(true);
    expect(lock.status).toBe('off');
  });

  it('asks again when the page becomes visible after the browser released the lock', async () => {
    const { api, sentinels } = fakeApi();
    let visible = true;
    const lock = new ScreenWakeLock(api, () => visible);
    const changes: string[] = [];
    lock.subscribe(() => changes.push(lock.status));
    lock.setWanted(true);
    await flush();
    visible = false;
    sentinels[0]!.systemRelease();
    expect(lock.status).toBe('pending');
    lock.handleVisible(); // still hidden: no request
    await flush();
    expect(sentinels).toHaveLength(1);
    visible = true;
    lock.handleVisible();
    await flush();
    expect(sentinels).toHaveLength(2);
    expect(lock.status).toBe('held');
    expect(changes).toContain('held');
  });

  it('does not ask again after release when the phase no longer wants it', async () => {
    const { api, sentinels } = fakeApi();
    const lock = new ScreenWakeLock(api, () => true);
    lock.setWanted(true);
    await flush();
    lock.setWanted(false);
    lock.handleVisible();
    await flush();
    expect(sentinels).toHaveLength(1);
  });

  it('reports unavailable when unsupported or refused, and never throws', async () => {
    const unsupported = new ScreenWakeLock(null, () => true);
    expect(unsupported.supported).toBe(false);
    unsupported.setWanted(true);
    expect(unsupported.status).toBe('unavailable');

    const { api, sentinels, setFail } = fakeApi({ fail: true });
    const refused = new ScreenWakeLock(api, () => true);
    refused.setWanted(true);
    await flush();
    expect(refused.status).toBe('unavailable');
    setFail(false);
    refused.handleVisible();
    await flush();
    expect(sentinels).toHaveLength(1);
    expect(refused.status).toBe('held');
  });

  it('remembers a refusal across phase changes until the page is visible again, then asks once more', async () => {
    const { api, sentinels, setFail } = fakeApi({ fail: true });
    const request = vi.spyOn(api, 'request');
    let visible = true;
    const lock = new ScreenWakeLock(api, () => visible);
    lock.setWanted(true);
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    expect(lock.status).toBe('unavailable');
    // Every phase change calls setWanted: none of them asks again (countdown, recording, pause, resume...).
    lock.setWanted(true);
    lock.setWanted(false);
    lock.setWanted(true);
    lock.setWanted(true);
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    expect(lock.status).toBe('unavailable');
    // A visibility event while still hidden changes nothing.
    visible = false;
    lock.handleVisible();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    // Visible again: exactly one more request, and a second refusal is remembered again.
    visible = true;
    lock.handleVisible();
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    lock.setWanted(true);
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    expect(lock.status).toBe('unavailable');
    // Once the browser allows it again, the next return to the page gets the lock.
    setFail(false);
    lock.handleVisible();
    await flush();
    expect(request).toHaveBeenCalledTimes(3);
    expect(sentinels).toHaveLength(1);
    expect(lock.status).toBe('held');
  });

  it('releases a lock that arrives after it stopped being wanted', async () => {
    const { api, sentinels } = fakeApi();
    const lock = new ScreenWakeLock(api, () => true);
    lock.setWanted(true);
    lock.setWanted(false); // before the request resolves
    await flush();
    expect(sentinels).toHaveLength(1);
    expect(sentinels[0]!.released).toBe(true);
    expect(lock.status).toBe('off');
  });
});

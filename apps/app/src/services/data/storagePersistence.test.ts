import { describe, expect, it, vi } from 'vitest';
import { requestPersistentStorage, storagePersistence, storagePersistenceText } from './storagePersistence';

describe('requestPersistentStorage', () => {
  it('asks the browser once and reports its answer', async () => {
    const granted = { persist: vi.fn(async () => true) };
    expect(await requestPersistentStorage(granted)).toBe('persisted');
    expect(granted.persist).toHaveBeenCalledTimes(1);
    expect(await requestPersistentStorage({ persist: async () => false })).toBe('not_persisted');
  });

  it('is feature-detected and never throws', async () => {
    expect(await requestPersistentStorage(undefined)).toBe('unsupported');
    expect(await requestPersistentStorage({})).toBe('unsupported');
    const rejects = { persist: vi.fn(async () => Promise.reject(new DOMException('blocked', 'InvalidStateError'))) };
    expect(await requestPersistentStorage(rejects)).toBe('not_persisted');
    const throws = {
      persist: vi.fn((): Promise<boolean> => {
        throw new TypeError('Illegal invocation');
      }),
    };
    expect(await requestPersistentStorage(throws)).toBe('not_persisted');
  });
});

describe('storagePersistence', () => {
  it('reads the current state for Settings', async () => {
    expect(await storagePersistence({ persisted: async () => true })).toBe('persisted');
    expect(await storagePersistence({ persisted: async () => false })).toBe('not_persisted');
    expect(await storagePersistence(undefined)).toBe('unsupported');
    expect(await storagePersistence({ persisted: async () => Promise.reject(new Error('no')) })).toBe('unsupported');
  });

  it('explains plainly what each state means', () => {
    expect(storagePersistenceText('persisted')).toMatch(/keeps MoveGuard data on this device until you delete it/);
    for (const state of ['not_persisted', 'unsupported'] as const) {
      const text = storagePersistenceText(state);
      expect(text).toMatch(/may clear MoveGuard data/);
      expect(text).toMatch(/Home Screen/);
      expect(text).not.toMatch(/—/);
    }
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { AdherenceSummary, RoutineLog } from '@moveguard/core';
import { loadAdherence } from './localAdherence';

const log = (startedAt: string): RoutineLog => ({ id: startedAt, routineId: 'r', clientLogId: startedAt, startedAt, completedAt: startedAt, status: 'completed', items: [] });

describe('loadAdherence', () => {
  it('counts device-only sessions on the local calendar day', async () => {
    const listRoutineLogs = vi.fn(async () => [log('2026-12-14T18:00:00-08:00'), log('2026-12-15T08:00:00-08:00')]);
    const repo = { mode: 'local' as const, listRoutineLogs, getAdherence: vi.fn() };
    const a = await loadAdherence(repo, 7, new Date('2026-12-15T09:00:00-08:00'), 'America/Los_Angeles');
    expect(listRoutineLogs).toHaveBeenCalledWith({ days: 8 });
    expect(a.byDay.slice(-2)).toEqual([{ date: '2026-12-14', status: 'completed' }, { date: '2026-12-15', status: 'completed' }]);
    expect(a).toMatchObject({ completedSessions: 2, streakDays: 2 });
    expect(repo.getAdherence).not.toHaveBeenCalled();
  });

  it('keeps the server summary in cloud mode', async () => {
    const summary = { days: 7 } as AdherenceSummary;
    const repo = { mode: 'cloud' as const, listRoutineLogs: vi.fn(), getAdherence: vi.fn(async () => summary) };
    expect(await loadAdherence(repo, 7)).toBe(summary);
    expect(repo.listRoutineLogs).not.toHaveBeenCalled();
  });
});

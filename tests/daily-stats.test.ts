import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeNextDailyStats,
  incrementTodayPracticeCount,
  loadDailyStats,
  normalizeDailyStats,
} from '../src/storage/daily-stats';

describe('daily practice flame stats', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts at count 1 and streak 1 on first practice of a new history', () => {
    const next = computeNextDailyStats(undefined, '2026-12-11');
    expect(next).toEqual({ date: '2026-12-11', count: 1, streakDays: 1 });
  });

  it('increments today count without double-incrementing streak on the same day', () => {
    const first = computeNextDailyStats(undefined, '2026-12-11');
    const second = computeNextDailyStats(first, '2026-12-11');
    expect(second).toEqual({ date: '2026-12-11', count: 2, streakDays: 1 });
  });

  it('preserves streak across consecutive days and increments streak on the new day first take', () => {
    const yesterday = { date: '2026-12-10', count: 8, streakDays: 4 };
    const morning = normalizeDailyStats(yesterday, '2026-12-11');
    expect(morning).toEqual({ date: '2026-12-11', count: 0, streakDays: 4 });

    const afterFirstTake = computeNextDailyStats(yesterday, '2026-12-11');
    expect(afterFirstTake).toEqual({ date: '2026-12-11', count: 1, streakDays: 5 });
  });

  it('resets streak when a day is missed', () => {
    const older = { date: '2026-12-08', count: 5, streakDays: 7 };
    expect(normalizeDailyStats(older, '2026-12-11')).toEqual({
      date: '2026-12-11',
      count: 0,
      streakDays: 0,
    });
    expect(computeNextDailyStats(older, '2026-12-11')).toEqual({
      date: '2026-12-11',
      count: 1,
      streakDays: 1,
    });
  });

  it('persists and reloads counts across calls', async () => {
    const initial = await loadDailyStats('2026-12-11');
    expect(initial.count).toBe(0);

    await incrementTodayPracticeCount('2026-12-11');
    await incrementTodayPracticeCount('2026-12-11');

    const reloaded = await loadDailyStats('2026-12-11');
    expect(reloaded).toEqual({ date: '2026-12-11', count: 2, streakDays: 1 });
  });
});

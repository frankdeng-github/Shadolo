import { logIgnoredError } from '../core/log';

export interface DailyPracticeStats {
  /** Local calendar date in YYYY-MM-DD */
  date: string;
  /** Number of shadowing attempts recorded today */
  count: number;
  /** Consecutive calendar days with at least one recorded sentence */
  streakDays: number;
}

const DAILY_STATS_KEY = 'shadolo_daily_practice_stats_v1';

export function formatLocalDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPreviousDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return '';
  const dt = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  dt.setDate(dt.getDate() - 1);
  return formatLocalDateKey(dt);
}

/**
 * Normalizes a persisted record against today's local date without incrementing.
 * Preserves streak if the user practiced yesterday; resets today's count to 0 on a new day.
 */
export function normalizeDailyStats(
  raw: Partial<DailyPracticeStats> | undefined,
  todayKey: string = formatLocalDateKey(),
): DailyPracticeStats {
  if (!raw || typeof raw.date !== 'string') {
    return { date: todayKey, count: 0, streakDays: 0 };
  }
  const safeCount = typeof raw.count === 'number' && raw.count > 0 ? Math.floor(raw.count) : 0;
  const safeStreak =
    typeof raw.streakDays === 'number' && raw.streakDays > 0 ? Math.floor(raw.streakDays) : 0;

  if (raw.date === todayKey) {
    return { date: todayKey, count: safeCount, streakDays: safeStreak };
  }
  if (raw.date === getPreviousDateKey(todayKey) && safeCount > 0) {
    return { date: todayKey, count: 0, streakDays: safeStreak };
  }
  return { date: todayKey, count: 0, streakDays: 0 };
}

/**
 * Computes the next daily stats record when the user completes a shadowing recording.
 */
export function computeNextDailyStats(
  raw: Partial<DailyPracticeStats> | undefined,
  todayKey: string = formatLocalDateKey(),
): DailyPracticeStats {
  const prev = normalizeDailyStats(raw, todayKey);
  if (prev.count === 0) {
    return {
      date: todayKey,
      count: 1,
      streakDays: prev.streakDays > 0 ? prev.streakDays + 1 : 1,
    };
  }
  return {
    date: todayKey,
    count: prev.count + 1,
    streakDays: Math.max(1, prev.streakDays),
  };
}

export async function loadDailyStats(
  todayKey: string = formatLocalDateKey(),
): Promise<DailyPracticeStats> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const result = await chrome.storage.local.get(DAILY_STATS_KEY);
      return normalizeDailyStats(
        result[DAILY_STATS_KEY] as Partial<DailyPracticeStats> | undefined,
        todayKey,
      );
    }
    const raw = localStorage.getItem(DAILY_STATS_KEY);
    return normalizeDailyStats(
      raw ? (JSON.parse(raw) as Partial<DailyPracticeStats>) : undefined,
      todayKey,
    );
  } catch (err) {
    logIgnoredError('daily-stats:load', err);
    return { date: todayKey, count: 0, streakDays: 0 };
  }
}

export async function incrementTodayPracticeCount(
  todayKey: string = formatLocalDateKey(),
): Promise<DailyPracticeStats> {
  const current = await loadDailyStats(todayKey);
  const next = computeNextDailyStats(current, todayKey);
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [DAILY_STATS_KEY]: next });
    } else {
      localStorage.setItem(DAILY_STATS_KEY, JSON.stringify(next));
    }
  } catch (err) {
    logIgnoredError('daily-stats:save', err);
  }
  return next;
}

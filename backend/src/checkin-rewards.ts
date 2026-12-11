export type RewardItemId = 'pro_1d' | 'pro_3d' | 'pro_7d' | 'streak_freeze';

export interface RewardCatalogItem {
  id: RewardItemId;
  costPoints: number;
  proDays: number;
  freezeDelta: number;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  badgeZh?: string;
  badgeEn?: string;
}

export const DAILY_GOAL_SENTENCES = 5;
export const DAILY_CHECKIN_POINTS = 10;
export const SPEAKING_BASE_POINTS = 5;
export const HIGH_SCORE_BONUS_POINTS = 3;
export const HIGH_SCORE_THRESHOLD = 80;
export const DAILY_GOAL_BONUS_POINTS = 20;
export const DAILY_SPEAKING_CAP_POINTS = 100;
export const MAX_STREAK_FREEZES = 2;
export const RESERVED_REWARDS_LEDGER_ENTITY_ID = '__shadolo_rewards_ledger__';

export const STREAK_MILESTONES: ReadonlyArray<{ days: number; bonusPoints: number }> = [
  { days: 3, bonusPoints: 15 },
  { days: 7, bonusPoints: 40 },
  { days: 14, bonusPoints: 80 },
  { days: 30, bonusPoints: 150 },
];

export const REWARD_CATALOG: ReadonlyArray<RewardCatalogItem> = [
  {
    id: 'pro_1d',
    costPoints: 60,
    proDays: 1,
    freezeDelta: 0,
    titleZh: '1 天 Pro 体验卡',
    titleEn: '1-Day Pro Pass',
    descZh: '解锁 24 小时高清云端发音与评分',
    descEn: '24h of HD cloud TTS & ASR scoring',
    badgeZh: '首日可换',
    badgeEn: 'Day-1 Goal',
  },
  {
    id: 'pro_3d',
    costPoints: 150,
    proDays: 3,
    freezeDelta: 0,
    titleZh: '3 天 Pro 加速卡',
    titleEn: '3-Day Pro Pass',
    descZh: '叠加 3 天 Pro 云端权益，立省 30 积分',
    descEn: 'Add 3 days of Pro · save 30 pts',
    badgeZh: '省 30 分',
    badgeEn: 'Save 30',
  },
  {
    id: 'pro_7d',
    costPoints: 300,
    proDays: 7,
    freezeDelta: 0,
    titleZh: '7 天 Pro 周卡',
    titleEn: '7-Day Pro Pass',
    descZh: '叠加整周 Pro 权益与全设备同步',
    descEn: 'Full week of Pro & cloud sync',
    badgeZh: '最划算',
    badgeEn: 'Best Value',
  },
  {
    id: 'streak_freeze',
    costPoints: 80,
    proDays: 0,
    freezeDelta: 1,
    titleZh: '连卡保护冻卡',
    titleEn: 'Streak Freeze',
    descZh: '漏练 1 天自动冰封护航，保住连胜不断档',
    descEn: 'Auto-protects your streak for 1 missed day',
  },
];

export interface PointsLedgerEntry {
  id: string;
  date: string;
  delta: number;
  reason: 'checkin' | 'practice' | 'daily_goal' | 'milestone' | 'redeem';
  labelZh: string;
  labelEn: string;
  createdAtMs: number;
}

export interface CheckinRewardsState {
  date: string;
  pointsBalance: number;
  totalPointsEarned: number;
  streakDays: number;
  bestStreakDays: number;
  streakFreezes: number;
  checkedInToday: boolean;
  todaySentences: number;
  todaySpeakingPoints: number;
  dailyGoalClaimed: boolean;
  lastActiveDate: string | null;
  checkedInDates: string[];
  frozenDates: string[];
  claimedMilestones: number[];
  recentHistory: PointsLedgerEntry[];
  updatedAtMs: number;
}

export interface CheckinActionOutcome {
  state: CheckinRewardsState;
  pointsDelta: number;
  milestoneBonus: number;
  milestoneDays: number | null;
  alreadyDone: boolean;
  freezeConsumed: boolean;
}

function parseDateKey(dateKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return dt;
}

function formatUtcDateKey(dt: Date): string {
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKey(dateKey);
  if (!dt) return dateKey;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcDateKey(dt);
}

function diffDateKeysDays(earlierKey: string, laterKey: string): number {
  const a = parseDateKey(earlierKey);
  const b = parseDateKey(laterKey);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/**
 * Accepts the client's local YYYY-MM-DD calendar date only if it is within ±1 day of server UTC,
 * preventing timezone friction while blocking clock-spoofing exploits.
 */
export function sanitizeClientDateKey(rawDate: string | undefined, nowMs = Date.now()): string {
  const serverUtcKey = formatUtcDateKey(new Date(nowMs));
  if (!rawDate) return serverUtcKey;
  const trimmed = rawDate.trim();
  if (!parseDateKey(trimmed)) return serverUtcKey;
  const diff = Math.abs(diffDateKeysDays(serverUtcKey, trimmed));
  return diff <= 1 ? trimmed : serverUtcKey;
}

export function getRewardCatalogItem(id: string): RewardCatalogItem | undefined {
  return REWARD_CATALOG.find((item) => item.id === id);
}

export function createInitialCheckinState(todayKey: string, nowMs = Date.now()): CheckinRewardsState {
  return {
    date: todayKey,
    pointsBalance: 0,
    totalPointsEarned: 0,
    streakDays: 0,
    bestStreakDays: 0,
    streakFreezes: 0,
    checkedInToday: false,
    todaySentences: 0,
    todaySpeakingPoints: 0,
    dailyGoalClaimed: false,
    lastActiveDate: null,
    checkedInDates: [],
    frozenDates: [],
    claimedMilestones: [],
    recentHistory: [],
    updatedAtMs: nowMs,
  };
}

function pruneRecentDates(dates: string[], todayKey: string): string[] {
  const unique = Array.from(new Set(dates.filter((d) => Boolean(parseDateKey(d))))).sort();
  return unique.filter((d) => {
    const gap = diffDateKeysDays(d, todayKey);
    return gap >= -1 && gap <= 45;
  });
}

function appendHistory(existing: PointsLedgerEntry[], entry: PointsLedgerEntry): PointsLedgerEntry[] {
  return [entry, ...existing].slice(0, 20);
}

export function normalizeCheckinState(
  raw: Partial<CheckinRewardsState> | null | undefined,
  todayKey: string,
  nowMs = Date.now(),
): { state: CheckinRewardsState; freezeConsumed: boolean } {
  const base = createInitialCheckinState(todayKey, nowMs);
  if (!raw || typeof raw.date !== 'string') {
    return { state: base, freezeConsumed: false };
  }

  const state: CheckinRewardsState = {
    ...base,
    ...raw,
    pointsBalance: Math.max(0, Math.floor(Number(raw.pointsBalance ?? 0))),
    totalPointsEarned: Math.max(0, Math.floor(Number(raw.totalPointsEarned ?? 0))),
    streakDays: Math.max(0, Math.floor(Number(raw.streakDays ?? 0))),
    bestStreakDays: Math.max(0, Math.floor(Number(raw.bestStreakDays ?? 0))),
    streakFreezes: Math.max(0, Math.min(MAX_STREAK_FREEZES, Math.floor(Number(raw.streakFreezes ?? 0)))),
    checkedInToday: Boolean(raw.checkedInToday),
    todaySentences: Math.max(0, Math.floor(Number(raw.todaySentences ?? 0))),
    todaySpeakingPoints: Math.max(0, Math.floor(Number(raw.todaySpeakingPoints ?? 0))),
    dailyGoalClaimed: Boolean(raw.dailyGoalClaimed),
    lastActiveDate: typeof raw.lastActiveDate === 'string' ? raw.lastActiveDate : null,
    checkedInDates: pruneRecentDates(Array.isArray(raw.checkedInDates) ? raw.checkedInDates : [], todayKey),
    frozenDates: pruneRecentDates(Array.isArray(raw.frozenDates) ? raw.frozenDates : [], todayKey),
    claimedMilestones: Array.isArray(raw.claimedMilestones)
      ? raw.claimedMilestones.filter((n): n is number => typeof n === 'number')
      : [],
    recentHistory: Array.isArray(raw.recentHistory) ? raw.recentHistory.slice(0, 20) : [],
    updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : nowMs,
  };

  if (state.date === todayKey) {
    return { state, freezeConsumed: false };
  }

  state.date = todayKey;
  state.checkedInToday = state.checkedInDates.includes(todayKey);
  state.todaySentences = 0;
  state.todaySpeakingPoints = 0;
  state.dailyGoalClaimed = false;

  if (!state.lastActiveDate || state.streakDays === 0) {
    state.streakDays = 0;
    state.claimedMilestones = [];
    return { state, freezeConsumed: false };
  }

  const gapDays = diffDateKeysDays(state.lastActiveDate, todayKey);
  if (gapDays <= 1) return { state, freezeConsumed: false };

  if (gapDays === 2 && state.streakFreezes > 0) {
    const yesterdayKey = shiftDateKey(todayKey, -1);
    state.streakFreezes -= 1;
    state.frozenDates = pruneRecentDates([...state.frozenDates, yesterdayKey], todayKey);
    state.lastActiveDate = yesterdayKey;
    state.updatedAtMs = nowMs;
    return { state, freezeConsumed: true };
  }

  state.streakDays = 0;
  state.claimedMilestones = [];
  return { state, freezeConsumed: false };
}

function applyDailyCheckinCore(
  state: CheckinRewardsState,
  todayKey: string,
  nowMs: number,
): {
  next: CheckinRewardsState;
  checkinBonus: number;
  milestoneBonus: number;
  milestoneDays: number | null;
} {
  if (state.checkedInToday) {
    return { next: state, checkinBonus: 0, milestoneBonus: 0, milestoneDays: null };
  }

  const nextStreak = state.streakDays > 0 ? state.streakDays + 1 : 1;
  const nextBest = Math.max(state.bestStreakDays, nextStreak);
  let milestoneBonus = 0;
  let milestoneDays: number | null = null;
  const nextClaimed = [...state.claimedMilestones];

  const hitMilestone = STREAK_MILESTONES.find(
    (m) => m.days === nextStreak && !nextClaimed.includes(m.days),
  );
  if (hitMilestone) {
    milestoneBonus = hitMilestone.bonusPoints;
    milestoneDays = hitMilestone.days;
    nextClaimed.push(hitMilestone.days);
  }

  const totalGain = DAILY_CHECKIN_POINTS + milestoneBonus;
  let history = appendHistory(state.recentHistory, {
    id: `checkin:${todayKey}`,
    date: todayKey,
    delta: DAILY_CHECKIN_POINTS,
    reason: 'checkin',
    labelZh: `每日打卡 · 连胜 ${nextStreak} 天`,
    labelEn: `Daily check-in · ${nextStreak}d streak`,
    createdAtMs: nowMs,
  });
  if (milestoneDays !== null && milestoneBonus > 0) {
    history = appendHistory(history, {
      id: `milestone:${todayKey}:${milestoneDays}`,
      date: todayKey,
      delta: milestoneBonus,
      reason: 'milestone',
      labelZh: `${milestoneDays} 天连胜里程碑奖励`,
      labelEn: `${milestoneDays}-day streak milestone`,
      createdAtMs: nowMs + 1,
    });
  }

  return {
    next: {
      ...state,
      date: todayKey,
      pointsBalance: state.pointsBalance + totalGain,
      totalPointsEarned: state.totalPointsEarned + totalGain,
      streakDays: nextStreak,
      bestStreakDays: nextBest,
      checkedInToday: true,
      lastActiveDate: todayKey,
      checkedInDates: pruneRecentDates([...state.checkedInDates, todayKey], todayKey),
      claimedMilestones: nextClaimed,
      recentHistory: history,
      updatedAtMs: nowMs,
    },
    checkinBonus: DAILY_CHECKIN_POINTS,
    milestoneBonus,
    milestoneDays,
  };
}

export function applyRewardsEvent(
  raw: Partial<CheckinRewardsState> | null | undefined,
  event: { type: 'checkin' | 'practice' | 'claim_goal'; score?: number | null },
  todayKey: string,
  nowMs = Date.now(),
): CheckinActionOutcome {
  const { state: norm, freezeConsumed } = normalizeCheckinState(raw, todayKey, nowMs);

  if (event.type === 'checkin') {
    if (norm.checkedInToday) {
      return { state: norm, pointsDelta: 0, milestoneBonus: 0, milestoneDays: null, alreadyDone: true, freezeConsumed };
    }
    const res = applyDailyCheckinCore(norm, todayKey, nowMs);
    return {
      state: res.next,
      pointsDelta: res.checkinBonus + res.milestoneBonus,
      milestoneBonus: res.milestoneBonus,
      milestoneDays: res.milestoneDays,
      alreadyDone: false,
      freezeConsumed,
    };
  }

  if (event.type === 'claim_goal') {
    if (norm.dailyGoalClaimed || norm.todaySentences < DAILY_GOAL_SENTENCES) {
      return {
        state: norm,
        pointsDelta: 0,
        milestoneBonus: 0,
        milestoneDays: null,
        alreadyDone: norm.dailyGoalClaimed,
        freezeConsumed,
      };
    }
    const history = appendHistory(norm.recentHistory, {
      id: `goal:${todayKey}`,
      date: todayKey,
      delta: DAILY_GOAL_BONUS_POINTS,
      reason: 'daily_goal',
      labelZh: `达成每日 ${DAILY_GOAL_SENTENCES} 句跟读目标宝箱`,
      labelEn: `Daily ${DAILY_GOAL_SENTENCES}-sentence goal chest`,
      createdAtMs: nowMs,
    });
    return {
      state: {
        ...norm,
        pointsBalance: norm.pointsBalance + DAILY_GOAL_BONUS_POINTS,
        totalPointsEarned: norm.totalPointsEarned + DAILY_GOAL_BONUS_POINTS,
        dailyGoalClaimed: true,
        recentHistory: history,
        updatedAtMs: nowMs,
      },
      pointsDelta: DAILY_GOAL_BONUS_POINTS,
      milestoneBonus: 0,
      milestoneDays: null,
      alreadyDone: false,
      freezeConsumed,
    };
  }

  // event.type === 'practice'
  const checked = applyDailyCheckinCore(norm, todayKey, nowMs);
  const afterCheckin = checked.next;
  const clampedScore =
    typeof event.score === 'number' && Number.isFinite(event.score)
      ? Math.max(0, Math.min(100, Math.round(event.score)))
      : null;
  const isHighScore = clampedScore !== null && clampedScore >= HIGH_SCORE_THRESHOLD;
  const rawEarned = SPEAKING_BASE_POINTS + (isHighScore ? HIGH_SCORE_BONUS_POINTS : 0);
  const remainingCap = Math.max(0, DAILY_SPEAKING_CAP_POINTS - afterCheckin.todaySpeakingPoints);
  const speakingPoints = Math.min(rawEarned, remainingCap);
  const nextSentences = afterCheckin.todaySentences + 1;

  let history = afterCheckin.recentHistory;
  if (speakingPoints > 0) {
    history = appendHistory(history, {
      id: `practice:${todayKey}:${nextSentences}:${nowMs}`,
      date: todayKey,
      delta: speakingPoints,
      reason: 'practice',
      labelZh: isHighScore ? `高分跟读奖励 (${clampedScore}%)` : '完成一句跟读对话',
      labelEn: isHighScore ? `High-score shadowing (${clampedScore}%)` : 'Completed shadowing take',
      createdAtMs: nowMs + 2,
    });
  }

  return {
    state: {
      ...afterCheckin,
      pointsBalance: afterCheckin.pointsBalance + speakingPoints,
      totalPointsEarned: afterCheckin.totalPointsEarned + speakingPoints,
      todaySentences: nextSentences,
      todaySpeakingPoints: afterCheckin.todaySpeakingPoints + speakingPoints,
      recentHistory: history,
      updatedAtMs: nowMs,
    },
    pointsDelta: checked.checkinBonus + checked.milestoneBonus + speakingPoints,
    milestoneBonus: checked.milestoneBonus,
    milestoneDays: checked.milestoneDays,
    alreadyDone: false,
    freezeConsumed,
  };
}

export function applyPointsRedemption(
  raw: Partial<CheckinRewardsState> | null | undefined,
  rewardId: RewardItemId,
  todayKey: string,
  nowMs = Date.now(),
):
  | { ok: true; state: CheckinRewardsState; item: RewardCatalogItem }
  | { ok: false; reason: 'INVALID_REWARD' | 'INSUFFICIENT_POINTS' | 'MAX_FREEZES_REACHED'; state: CheckinRewardsState } {
  const { state: norm } = normalizeCheckinState(raw, todayKey, nowMs);
  const item = getRewardCatalogItem(rewardId);
  if (!item) return { ok: false, reason: 'INVALID_REWARD', state: norm };
  if (item.freezeDelta > 0 && norm.streakFreezes >= MAX_STREAK_FREEZES) {
    return { ok: false, reason: 'MAX_FREEZES_REACHED', state: norm };
  }
  if (norm.pointsBalance < item.costPoints) {
    return { ok: false, reason: 'INSUFFICIENT_POINTS', state: norm };
  }

  const history = appendHistory(norm.recentHistory, {
    id: `redeem:${rewardId}:${nowMs}`,
    date: todayKey,
    delta: -item.costPoints,
    reason: 'redeem',
    labelZh: `兑换 ${item.titleZh}`,
    labelEn: `Redeemed ${item.titleEn}`,
    createdAtMs: nowMs,
  });

  return {
    ok: true,
    item,
    state: {
      ...norm,
      pointsBalance: norm.pointsBalance - item.costPoints,
      streakFreezes: Math.min(MAX_STREAK_FREEZES, norm.streakFreezes + item.freezeDelta),
      recentHistory: history,
      updatedAtMs: nowMs,
    },
  };
}

export type LeaderboardMode = 'streak' | 'points';

export interface LeaderboardEntry {
  rank: number;
  displayName: string;
  avatarSeed: string;
  streakDays: number;
  bestStreakDays: number;
  totalPointsEarned: number;
  checkedInToday: boolean;
  isCurrentUser: boolean;
}

export interface LeaderboardNextTarget {
  targetRank: number;
  streakGap: number;
  pointsGap: number;
}

export interface RewardsLeaderboardSnapshot {
  date: string;
  board: LeaderboardMode;
  checkedInTodayCount: number;
  activeStreakersCount: number;
  totalRankedCount: number;
  myRank: number | null;
  myPercentile: number | null;
  myEntry: LeaderboardEntry | null;
  nextTarget: LeaderboardNextTarget | null;
  topEntries: LeaderboardEntry[];
  updatedAtMs: number;
}

export interface RawUserRewardsRecord {
  userId: string;
  email: string | null;
  ledger: Partial<CheckinRewardsState> | null;
}

export function maskLeaderboardDisplayName(email: string | null | undefined, userId: string): string {
  const raw = (email ?? '').trim();
  const atIdx = raw.indexOf('@');
  const local = (atIdx > 0 ? raw.slice(0, atIdx) : raw || userId.replace(/^user[_-]?/i, '')).trim();
  if (!local) return 'Learner';
  if (local.length <= 2) return `${local[0]}***`;
  if (local.length <= 4) return `${local[0]}**${local[local.length - 1]}`;
  return `${local.slice(0, 2)}***${local.slice(-2)}`;
}

function deriveAvatarSeed(displayName: string): string {
  const clean = displayName.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '');
  return (clean.slice(0, 2) || 'L').toUpperCase();
}

/**
 * Pure server-side leaderboard aggregator across all user check-in ledgers.
 * Normalizes every user's streak against `todayKey` so expired streaks never pollute active rankings.
 */
export function buildRewardsLeaderboard(
  records: ReadonlyArray<RawUserRewardsRecord>,
  params: {
    todayKey: string;
    board: LeaderboardMode;
    currentUserId?: string | null;
    limit?: number;
    nowMs?: number;
  },
): RewardsLeaderboardSnapshot {
  const { todayKey, board, currentUserId = null, limit = 10, nowMs = Date.now() } = params;

  interface Candidate {
    userId: string;
    displayName: string;
    avatarSeed: string;
    streakDays: number;
    bestStreakDays: number;
    totalPointsEarned: number;
    checkedInToday: boolean;
    isCurrentUser: boolean;
  }

  let checkedInTodayCount = 0;
  let activeStreakersCount = 0;
  const candidates: Candidate[] = [];

  for (const rec of records) {
    const { state } = normalizeCheckinState(rec.ledger, todayKey, nowMs);
    if (state.checkedInToday) checkedInTodayCount += 1;
    if (state.streakDays > 0) activeStreakersCount += 1;

    const isEligible =
      state.checkedInToday ||
      state.streakDays > 0 ||
      state.totalPointsEarned > 0 ||
      state.bestStreakDays > 0;
    if (!isEligible) continue;

    const displayName = maskLeaderboardDisplayName(rec.email, rec.userId);
    candidates.push({
      userId: rec.userId,
      displayName,
      avatarSeed: deriveAvatarSeed(displayName),
      streakDays: state.streakDays,
      bestStreakDays: state.bestStreakDays,
      totalPointsEarned: state.totalPointsEarned,
      checkedInToday: state.checkedInToday,
      isCurrentUser: Boolean(currentUserId && rec.userId === currentUserId),
    });
  }

  candidates.sort((a, b) => {
    if (board === 'points') {
      if (b.totalPointsEarned !== a.totalPointsEarned) return b.totalPointsEarned - a.totalPointsEarned;
      if (b.streakDays !== a.streakDays) return b.streakDays - a.streakDays;
      if (Number(b.checkedInToday) !== Number(a.checkedInToday)) {
        return Number(b.checkedInToday) - Number(a.checkedInToday);
      }
      if (b.bestStreakDays !== a.bestStreakDays) return b.bestStreakDays - a.bestStreakDays;
      return a.userId.localeCompare(b.userId);
    }

    if (b.streakDays !== a.streakDays) return b.streakDays - a.streakDays;
    if (Number(b.checkedInToday) !== Number(a.checkedInToday)) {
      return Number(b.checkedInToday) - Number(a.checkedInToday);
    }
    if (b.totalPointsEarned !== a.totalPointsEarned) return b.totalPointsEarned - a.totalPointsEarned;
    if (b.bestStreakDays !== a.bestStreakDays) return b.bestStreakDays - a.bestStreakDays;
    return a.userId.localeCompare(b.userId);
  });

  const totalRankedCount = candidates.length;
  const toEntry = (c: Candidate, idx: number): LeaderboardEntry => ({
    rank: idx + 1,
    displayName: c.displayName,
    avatarSeed: c.avatarSeed,
    streakDays: c.streakDays,
    bestStreakDays: c.bestStreakDays,
    totalPointsEarned: c.totalPointsEarned,
    checkedInToday: c.checkedInToday,
    isCurrentUser: c.isCurrentUser,
  });

  const myIndex = currentUserId ? candidates.findIndex((c) => c.userId === currentUserId) : -1;
  const myRank = myIndex >= 0 ? myIndex + 1 : null;
  const myEntry = myIndex >= 0 ? toEntry(candidates[myIndex]!, myIndex) : null;
  const myPercentile =
    myRank !== null && totalRankedCount > 1
      ? Math.round(((totalRankedCount - myRank) / totalRankedCount) * 100)
      : null;

  let nextTarget: LeaderboardNextTarget | null = null;
  if (myIndex > 0 && myEntry) {
    const above = candidates[myIndex - 1]!;
    nextTarget = {
      targetRank: myIndex,
      streakGap: Math.max(0, above.streakDays - myEntry.streakDays),
      pointsGap: Math.max(0, above.totalPointsEarned - myEntry.totalPointsEarned + 1),
    };
  }

  return {
    date: todayKey,
    board,
    checkedInTodayCount,
    activeStreakersCount,
    totalRankedCount,
    myRank,
    myPercentile,
    myEntry,
    nextTarget,
    topEntries: candidates.slice(0, Math.max(1, limit)).map(toEntry),
    updatedAtMs: nowMs,
  };
}

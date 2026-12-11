import { logIgnoredError } from '../core/log';
import {
  applyClaimDailyGoalChest,
  applyManualCheckin,
  applyPointsRedemption,
  applyPracticeReward,
  createInitialCheckinState,
  normalizeCheckinState,
  type CheckinActionOutcome,
  type CheckinRewardsState,
  type RewardCatalogItem,
  type RewardItemId,
} from '../core/checkin-rewards';
import { formatLocalDateKey } from './daily-stats';

const CHECKIN_STORAGE_KEY = 'shadolo_checkin_rewards_v1';

export async function loadCheckinState(
  todayKey: string = formatLocalDateKey(),
): Promise<CheckinRewardsState> {
  try {
    let raw: Partial<CheckinRewardsState> | undefined;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const result = await chrome.storage.local.get(CHECKIN_STORAGE_KEY);
      raw = result[CHECKIN_STORAGE_KEY] as Partial<CheckinRewardsState> | undefined;
    } else if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(CHECKIN_STORAGE_KEY);
      raw = stored ? (JSON.parse(stored) as Partial<CheckinRewardsState>) : undefined;
    }
    const { state, freezeConsumed } = normalizeCheckinState(raw, todayKey);
    if (freezeConsumed) {
      await saveCheckinState(state);
    }
    return state;
  } catch (err) {
    logIgnoredError('checkin-store:load', err);
    return createInitialCheckinState(todayKey);
  }
}

export async function saveCheckinState(state: CheckinRewardsState): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [CHECKIN_STORAGE_KEY]: state });
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CHECKIN_STORAGE_KEY, JSON.stringify(state));
    }
  } catch (err) {
    logIgnoredError('checkin-store:save', err);
  }
}

export async function performLocalCheckin(
  todayKey: string = formatLocalDateKey(),
): Promise<CheckinActionOutcome> {
  const current = await loadCheckinState(todayKey);
  const outcome = applyManualCheckin(current, todayKey);
  await saveCheckinState(outcome.state);
  return outcome;
}

export async function recordLocalPracticePoints(
  score: number | null,
  todayKey: string = formatLocalDateKey(),
): Promise<CheckinActionOutcome> {
  const current = await loadCheckinState(todayKey);
  const outcome = applyPracticeReward(current, score, todayKey);
  await saveCheckinState(outcome.state);
  return outcome;
}

export async function claimLocalDailyGoalChest(
  todayKey: string = formatLocalDateKey(),
): Promise<CheckinActionOutcome> {
  const current = await loadCheckinState(todayKey);
  const outcome = applyClaimDailyGoalChest(current, todayKey);
  await saveCheckinState(outcome.state);
  return outcome;
}

export async function redeemLocalReward(
  rewardId: RewardItemId,
  todayKey: string = formatLocalDateKey(),
): Promise<
  | { ok: true; state: CheckinRewardsState; item: RewardCatalogItem }
  | { ok: false; reason: 'INVALID_REWARD' | 'INSUFFICIENT_POINTS' | 'MAX_FREEZES_REACHED'; state: CheckinRewardsState }
> {
  const current = await loadCheckinState(todayKey);
  const res = applyPointsRedemption(current, rewardId, todayKey);
  if (res.ok) {
    await saveCheckinState(res.state);
  }
  return res;
}

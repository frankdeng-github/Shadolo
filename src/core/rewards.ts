export type RewardTier = 'retry' | 'good' | 'great' | 'awesome' | 'perfect';

export type RewardVoiceClip = 'good' | 'great' | 'awesome' | 'perfect' | 'unbelievable';

export interface ComboState {
  comboStreak: number;
  bestComboStreak: number;
  lastComboUnitIndex: number | null;
}

export interface RewardEvaluation {
  tier: RewardTier;
  voiceClip: RewardVoiceClip | null;
  score: number;
  isFlawless: boolean;
  comboStreak: number;
  semitoneShift: number;
  isMilestone: boolean;
  particleCount: number;
}

export interface SessionScoreSummary {
  attemptedCount: number;
  averageScore: number | null;
  bestComboStreak: number;
}

const REWARD_TIER_THRESHOLDS = {
  good: 60,
  great: 70,
  awesome: 80,
  perfect: 90,
} as const;

export const MAX_COMBO_SEMITONES = 7;

/**
 * Map a 0-100 shadowing score to one of 5 Acoustic Studio tiers.
 */
export function getRewardTier(score: number): RewardTier {
  const normalized = Math.max(0, Math.min(100, Math.round(score)));
  if (normalized >= REWARD_TIER_THRESHOLDS.perfect) return 'perfect';
  if (normalized >= REWARD_TIER_THRESHOLDS.awesome) return 'awesome';
  if (normalized >= REWARD_TIER_THRESHOLDS.great) return 'great';
  if (normalized >= REWARD_TIER_THRESHOLDS.good) return 'good';
  return 'retry';
}

/**
 * Compute pitch escalation in semitones for active combo streaks (capped at a pure 5th).
 */
export function getComboPitchSemitones(comboStreak: number): number {
  if (!Number.isFinite(comboStreak) || comboStreak <= 1) return 0;
  return Math.min(MAX_COMBO_SEMITONES, Math.floor(comboStreak) - 1);
}

/**
 * Highlight key streak milestones (3x, 5x, 10x, 15x, ...).
 */
export function isComboMilestone(comboStreak: number): boolean {
  if (!Number.isInteger(comboStreak) || comboStreak < 3) return false;
  return comboStreak === 3 || comboStreak === 5 || (comboStreak >= 10 && comboStreak % 5 === 0);
}

/**
 * Authoritative combo transition rule shared by sessionReducer and App audio orchestration:
 * - >= 70%: extends combo (+1) once per distinct unit index (anti-farming on repeated retries)
 * - 60..69% ("Good"): grace band that preserves active combo without breaking flow
 * - < 60%: resets active combo to 0
 * - null (audio-only / ASR off): leaves combo untouched
 */
export function computeNextComboState(
  prev: ComboState,
  score: number | null,
  currentIndex: number,
): ComboState {
  if (score === null) return prev;
  const normalized = Math.max(0, Math.min(100, Math.round(score)));

  if (normalized >= REWARD_TIER_THRESHOLDS.great) {
    if (prev.lastComboUnitIndex === currentIndex) {
      return prev;
    }
    const nextCombo = prev.comboStreak + 1;
    return {
      comboStreak: nextCombo,
      bestComboStreak: Math.max(prev.bestComboStreak, nextCombo),
      lastComboUnitIndex: currentIndex,
    };
  }

  if (normalized >= REWARD_TIER_THRESHOLDS.good) {
    return prev;
  }

  return {
    comboStreak: 0,
    bestComboStreak: prev.bestComboStreak,
    lastComboUnitIndex: null,
  };
}

/**
 * Evaluate full acoustic/visual reward parameters for a scored shadowing attempt.
 */
export function evaluateReward(score: number, comboStreak: number): RewardEvaluation {
  const normalized = Math.max(0, Math.min(100, Math.round(score)));
  const tier = getRewardTier(normalized);
  const safeCombo = Math.max(0, Math.floor(comboStreak));
  const isFlawless = normalized >= 100;
  const isUnbelievable = isFlawless || (tier === 'perfect' && safeCombo >= 5);

  const voiceClip: RewardVoiceClip | null =
    tier === 'retry'
      ? null
      : isUnbelievable
        ? 'unbelievable'
        : tier;

  const particleCount =
    tier === 'perfect' ? 16 : tier === 'awesome' ? 10 : tier === 'great' ? 6 : 0;

  return {
    tier,
    voiceClip,
    score: normalized,
    isFlawless,
    comboStreak: safeCombo,
    semitoneShift: tier === 'retry' ? 0 : getComboPitchSemitones(safeCombo),
    isMilestone: tier !== 'retry' && isComboMilestone(safeCombo),
    particleCount,
  };
}

/**
 * Aggregate completed session scores for the end-of-session summary.
 */
export function summarizeSessionScores(
  scoresByIndex: Record<number, number>,
  bestComboStreak: number,
): SessionScoreSummary {
  const values = Object.values(scoresByIndex).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v),
  );
  if (values.length === 0) {
    return {
      attemptedCount: 0,
      averageScore: null,
      bestComboStreak: Math.max(0, Math.floor(bestComboStreak)),
    };
  }
  const sum = values.reduce((acc, v) => acc + v, 0);
  return {
    attemptedCount: values.length,
    averageScore: Math.round(sum / values.length),
    bestComboStreak: Math.max(0, Math.floor(bestComboStreak)),
  };
}

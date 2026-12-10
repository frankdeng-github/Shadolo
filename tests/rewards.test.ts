import { describe, expect, it } from 'vitest';
import {
  computeNextComboState,
  evaluateReward,
  getComboPitchSemitones,
  getRewardTier,
  isComboMilestone,
  MAX_COMBO_SEMITONES,
  summarizeSessionScores,
} from '../src/core/rewards';
import { shiftFrequencyBySemitones } from '../src/audio/reward-sfx';

describe('Tiered Acoustic Rewards & Combo Progression', () => {
  it('maps boundary scores cleanly to the 5 reward tiers', () => {
    expect(getRewardTier(0)).toBe('retry');
    expect(getRewardTier(59)).toBe('retry');
    expect(getRewardTier(60)).toBe('good');
    expect(getRewardTier(69)).toBe('good');
    expect(getRewardTier(70)).toBe('great');
    expect(getRewardTier(79)).toBe('great');
    expect(getRewardTier(80)).toBe('awesome');
    expect(getRewardTier(89)).toBe('awesome');
    expect(getRewardTier(90)).toBe('perfect');
    expect(getRewardTier(99)).toBe('perfect');
    expect(getRewardTier(100)).toBe('perfect');
  });

  it('escalates combo pitch smoothly by semitone and caps at a pure fifth (+7)', () => {
    expect(getComboPitchSemitones(0)).toBe(0);
    expect(getComboPitchSemitones(1)).toBe(0);
    expect(getComboPitchSemitones(2)).toBe(1);
    expect(getComboPitchSemitones(3)).toBe(2);
    expect(getComboPitchSemitones(8)).toBe(MAX_COMBO_SEMITONES);
    expect(getComboPitchSemitones(25)).toBe(MAX_COMBO_SEMITONES);

    // 12 semitones doubles frequency; 7 semitones is ~1.4983x (pure fifth)
    expect(shiftFrequencyBySemitones(440, 0)).toBe(440);
    expect(shiftFrequencyBySemitones(440, 12)).toBeCloseTo(880, 4);
    expect(shiftFrequencyBySemitones(523.25, 7)).toBeCloseTo(783.99, 1);
  });

  it('identifies streak milestones and configures celebration particles by tier', () => {
    expect(isComboMilestone(2)).toBe(false);
    expect(isComboMilestone(3)).toBe(true);
    expect(isComboMilestone(4)).toBe(false);
    expect(isComboMilestone(5)).toBe(true);
    expect(isComboMilestone(10)).toBe(true);
    expect(isComboMilestone(15)).toBe(true);

    const retryEval = evaluateReward(42, 3);
    expect(retryEval.tier).toBe('retry');
    expect(retryEval.voiceClip).toBeNull();
    expect(retryEval.semitoneShift).toBe(0);
    expect(retryEval.isMilestone).toBe(false);
    expect(retryEval.particleCount).toBe(0);

    const goodEval = evaluateReward(66, 2);
    expect(goodEval.tier).toBe('good');
    expect(goodEval.voiceClip).toBe('good');
    expect(goodEval.semitoneShift).toBe(1);
    expect(goodEval.particleCount).toBe(0);

    const greatEval = evaluateReward(74, 2);
    expect(greatEval.tier).toBe('great');
    expect(greatEval.voiceClip).toBe('great');
    expect(greatEval.particleCount).toBe(6);

    const awesomeEval = evaluateReward(85, 3);
    expect(awesomeEval.tier).toBe('awesome');
    expect(awesomeEval.voiceClip).toBe('awesome');
    expect(awesomeEval.isMilestone).toBe(true);
    expect(awesomeEval.particleCount).toBe(10);

    const perfectEval = evaluateReward(94, 2);
    expect(perfectEval.tier).toBe('perfect');
    expect(perfectEval.voiceClip).toBe('perfect');
    expect(perfectEval.particleCount).toBe(16);

    const streakPerfectEval = evaluateReward(92, 5);
    expect(streakPerfectEval.tier).toBe('perfect');
    expect(streakPerfectEval.voiceClip).toBe('unbelievable');

    const flawlessEval = evaluateReward(100, 5);
    expect(flawlessEval.tier).toBe('perfect');
    expect(flawlessEval.voiceClip).toBe('unbelievable');
    expect(flawlessEval.isFlawless).toBe(true);
    expect(flawlessEval.isMilestone).toBe(true);
    expect(flawlessEval.particleCount).toBe(16);
  });

  it('prevents same-sentence combo farming while preserving grace-band streaks', () => {
    let combo = { comboStreak: 0, bestComboStreak: 0, lastComboUnitIndex: null as number | null };

    // First unit >= 70% starts streak
    combo = computeNextComboState(combo, 78, 0);
    expect(combo).toEqual({ comboStreak: 1, bestComboStreak: 1, lastComboUnitIndex: 0 });

    // Retrying same unit 0 does not farm combo
    combo = computeNextComboState(combo, 95, 0);
    expect(combo).toEqual({ comboStreak: 1, bestComboStreak: 1, lastComboUnitIndex: 0 });

    // Next unit >= 70% increments to 2x
    combo = computeNextComboState(combo, 82, 1);
    expect(combo).toEqual({ comboStreak: 2, bestComboStreak: 2, lastComboUnitIndex: 1 });

    // Unit 2 at 65% ("Good") acts as grace band without breaking 2x streak
    combo = computeNextComboState(combo, 65, 2);
    expect(combo).toEqual({ comboStreak: 2, bestComboStreak: 2, lastComboUnitIndex: 1 });

    // Audio-only null score leaves combo untouched
    combo = computeNextComboState(combo, null, 3);
    expect(combo).toEqual({ comboStreak: 2, bestComboStreak: 2, lastComboUnitIndex: 1 });

    // Below 60% resets active streak but preserves bestComboStreak
    combo = computeNextComboState(combo, 45, 3);
    expect(combo).toEqual({ comboStreak: 0, bestComboStreak: 2, lastComboUnitIndex: null });
  });

  it('summarizes completed session scores cleanly', () => {
    expect(summarizeSessionScores({}, 0)).toEqual({
      attemptedCount: 0,
      averageScore: null,
      bestComboStreak: 0,
    });

    expect(summarizeSessionScores({ 0: 70, 1: 85, 2: 94 }, 3)).toEqual({
      attemptedCount: 3,
      averageScore: 83,
      bestComboStreak: 3,
    });
  });
});

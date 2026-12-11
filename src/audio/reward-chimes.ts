import type { RewardEvaluation, RewardVoiceClip } from '../core/rewards';

export interface ChimeNote {
  hz: number;
  offsetSec: number;
  durSec: number;
  gain: number;
}

interface TierChimeSpec {
  notes: ChimeNote[];
  voiceOffsetSec: number;
}

interface RewardPreviewStep {
  delayMs: number;
  evalData: RewardEvaluation;
}

const NOTE_C5 = 523.25;
const NOTE_E5 = 659.25;
const NOTE_G5 = 783.99;
const NOTE_B5 = 987.77;
const NOTE_C6 = 1046.5;
const NOTE_E6 = 1318.51;

export const ALL_VOICE_CLIPS: RewardVoiceClip[] = [
  'good',
  'great',
  'awesome',
  'perfect',
  'unbelievable',
];

export const VOICE_FALLBACK_TEXT: Record<RewardVoiceClip, string> = {
  good: 'Good!',
  great: 'Great!',
  awesome: 'Awesome!',
  perfect: 'Perfect!',
  unbelievable: 'Unbelievable!',
};

export function shiftFrequencyBySemitones(baseHz: number, semitones: number): number {
  if (!semitones) return baseHz;
  return baseHz * Math.pow(2, semitones / 12);
}

const TIER_CHIME_TABLE: Record<Exclude<RewardEvaluation['tier'], 'retry'>, TierChimeSpec> = {
  good: {
    notes: [{ hz: NOTE_C5, offsetSec: 0, durSec: 0.19, gain: 0.9 }],
    voiceOffsetSec: 0.07,
  },
  great: {
    notes: [
      { hz: NOTE_C5, offsetSec: 0, durSec: 0.16, gain: 0.85 },
      { hz: NOTE_E5, offsetSec: 0.068, durSec: 0.22, gain: 1.0 },
    ],
    voiceOffsetSec: 0.08,
  },
  awesome: {
    notes: [
      { hz: NOTE_C5, offsetSec: 0, durSec: 0.16, gain: 0.8 },
      { hz: NOTE_E5, offsetSec: 0.056, durSec: 0.18, gain: 0.9 },
      { hz: NOTE_G5, offsetSec: 0.112, durSec: 0.25, gain: 1.0 },
    ],
    voiceOffsetSec: 0.09,
  },
  perfect: {
    notes: [
      { hz: NOTE_C5, offsetSec: 0, durSec: 0.17, gain: 0.78 },
      { hz: NOTE_E5, offsetSec: 0.052, durSec: 0.19, gain: 0.86 },
      { hz: NOTE_G5, offsetSec: 0.104, durSec: 0.23, gain: 0.94 },
      { hz: NOTE_C6, offsetSec: 0.156, durSec: 0.3, gain: 1.0 },
    ],
    voiceOffsetSec: 0.1,
  },
};

export function getTierChimeSpec(evaluation: RewardEvaluation): TierChimeSpec | null {
  if (evaluation.tier === 'retry') return null;
  const base = TIER_CHIME_TABLE[evaluation.tier];
  const notes = [...base.notes];
  if (evaluation.tier === 'perfect' && (evaluation.isFlawless || evaluation.voiceClip === 'unbelievable')) {
    notes.push({ hz: NOTE_E6, offsetSec: 0.205, durSec: 0.26, gain: 0.56 });
  }
  return { notes, voiceOffsetSec: base.voiceOffsetSec };
}

export const GRADUATED_CHIME_NOTES: ChimeNote[] = [
  { hz: NOTE_G5, offsetSec: 0, durSec: 0.15, gain: 0.68 },
  { hz: NOTE_C6, offsetSec: 0.072, durSec: 0.22, gain: 0.85 },
];

export const SESSION_COMPLETE_NOTES: ChimeNote[] = [
  { hz: NOTE_C5, offsetSec: 0, durSec: 0.22, gain: 0.75 },
  { hz: NOTE_E5, offsetSec: 0.065, durSec: 0.24, gain: 0.84 },
  { hz: NOTE_G5, offsetSec: 0.13, durSec: 0.28, gain: 0.92 },
  { hz: NOTE_B5, offsetSec: 0.195, durSec: 0.28, gain: 0.82 },
  { hz: NOTE_C6, offsetSec: 0.26, durSec: 0.36, gain: 1.0 },
];

function makePreviewStep(
  delayMs: number,
  tier: Exclude<RewardEvaluation['tier'], 'retry'>,
  voiceClip: RewardVoiceClip,
  score: number,
  comboStreak: number,
  particleCount: number,
  opts: { isFlawless?: boolean; isMilestone?: boolean } = {},
): RewardPreviewStep {
  return {
    delayMs,
    evalData: {
      tier,
      voiceClip,
      score,
      isFlawless: opts.isFlawless ?? false,
      comboStreak,
      semitoneShift: comboStreak - 1,
      isMilestone: opts.isMilestone ?? false,
      particleCount,
    },
  };
}

export const REWARD_PREVIEW_LADDER: RewardPreviewStep[] = [
  makePreviewStep(0, 'good', 'good', 65, 1, 0),
  makePreviewStep(820, 'great', 'great', 76, 2, 6),
  makePreviewStep(1680, 'awesome', 'awesome', 86, 3, 10, { isMilestone: true }),
  makePreviewStep(2620, 'perfect', 'perfect', 95, 4, 16),
  makePreviewStep(3600, 'perfect', 'unbelievable', 100, 5, 16, {
    isFlawless: true,
    isMilestone: true,
  }),
];

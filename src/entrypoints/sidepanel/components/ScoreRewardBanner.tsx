import React, { useEffect, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowCounterClockwise,
  CheckCircle,
  Fire,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  TrendUp,
  Trophy,
  type Icon as PhosphorIcon,
} from '@phosphor-icons/react';
import type { RewardFeedbackMode, ScoreResult, UiLocale } from '../../../core/types';
import { t } from '../../../core/i18n';
import { evaluateReward, type RewardEvaluation, type RewardTier } from '../../../core/rewards';
import { ShadoloMascot } from '../../shared/ShadoloMascot';

type I18nKey = Parameters<typeof t>[1];

interface ScoreRewardBannerProps {
  locale: UiLocale;
  latestScore: ScoreResult | null;
  attemptToken: number;
  comboStreak: number;
  playbackRate: number;
  rewardFeedbackMode: RewardFeedbackMode;
  onToggleRewardSound: () => void;
}

interface ParticleSpec {
  dx: number;
  dy: number;
  rot: number;
  delayMs: number;
  shape: 'bar' | 'dot';
  color: string;
}

interface TierMeta {
  scoreColor: string;
  headlineColor: string;
  cardBg: string;
  cardBorder: string;
  iconBg: string;
  labelKey: I18nKey;
  subKey: I18nKey;
  Icon: PhosphorIcon;
}

const REWARD_TIER_META: Record<RewardTier, TierMeta> = {
  perfect: {
    scoreColor: 'var(--accent-highlight-ink)',
    headlineColor: 'var(--accent-highlight-ink)',
    cardBg: 'var(--accent-highlight-soft)',
    cardBorder: 'var(--accent-highlight)',
    iconBg: 'var(--bg-surface)',
    labelKey: 'rewardTierPerfect',
    subKey: 'rewardSubPerfect',
    Icon: Trophy,
  },
  awesome: {
    scoreColor: 'var(--semantic-correct)',
    headlineColor: 'var(--semantic-correct)',
    cardBg: 'var(--semantic-correct-soft)',
    cardBorder: 'var(--semantic-correct)',
    iconBg: 'var(--bg-surface)',
    labelKey: 'rewardTierAwesome',
    subKey: 'rewardSubAwesome',
    Icon: Sparkle,
  },
  great: {
    scoreColor: 'var(--accent-primary-ink)',
    headlineColor: 'var(--accent-primary-ink)',
    cardBg: 'var(--accent-primary-soft)',
    cardBorder: 'var(--accent-primary)',
    iconBg: 'var(--bg-surface)',
    labelKey: 'rewardTierGreat',
    subKey: 'rewardSubGreat',
    Icon: TrendUp,
  },
  good: {
    scoreColor: 'var(--semantic-close)',
    headlineColor: 'var(--semantic-close)',
    cardBg: 'var(--semantic-close-soft)',
    cardBorder: 'var(--semantic-close)',
    iconBg: 'var(--bg-surface)',
    labelKey: 'rewardTierGood',
    subKey: 'rewardSubGood',
    Icon: CheckCircle,
  },
  retry: {
    scoreColor: 'var(--semantic-missed)',
    headlineColor: 'var(--semantic-missed)',
    cardBg: 'var(--bg-subtle)',
    cardBorder: 'var(--border-subtle)',
    iconBg: 'var(--semantic-missed-soft)',
    labelKey: 'rewardTierRetry',
    subKey: 'rewardSubRetry',
    Icon: ArrowCounterClockwise,
  },
};

const GREAT_PARTICLES: ParticleSpec[] = [
  { dx: -28, dy: -20, rot: -24, delayMs: 0, shape: 'bar', color: 'var(--accent-primary)' },
  { dx: -10, dy: -30, rot: -10, delayMs: 18, shape: 'dot', color: 'var(--accent-highlight)' },
  { dx: 12, dy: -32, rot: 14, delayMs: 12, shape: 'bar', color: 'var(--accent-primary)' },
  { dx: 32, dy: -20, rot: 28, delayMs: 26, shape: 'dot', color: 'var(--accent-highlight)' },
  { dx: 36, dy: 4, rot: 40, delayMs: 32, shape: 'bar', color: 'var(--semantic-correct)' },
  { dx: -32, dy: 6, rot: -38, delayMs: 22, shape: 'dot', color: 'var(--semantic-correct)' },
];

const AWESOME_EXTRA_PARTICLES: ParticleSpec[] = [
  { dx: -44, dy: -12, rot: -42, delayMs: 15, shape: 'bar', color: 'var(--semantic-correct)' },
  { dx: 46, dy: -10, rot: 46, delayMs: 28, shape: 'bar', color: 'var(--accent-primary)' },
  { dx: 22, dy: 16, rot: 22, delayMs: 36, shape: 'dot', color: 'var(--accent-highlight)' },
  { dx: -20, dy: 16, rot: -20, delayMs: 20, shape: 'bar', color: 'var(--accent-highlight)' },
];

const PERFECT_EXTRA_PARTICLES: ParticleSpec[] = [
  { dx: -52, dy: -22, rot: -38, delayMs: 16, shape: 'bar', color: 'var(--accent-highlight)' },
  { dx: -4, dy: -40, rot: -6, delayMs: 24, shape: 'bar', color: 'var(--accent-highlight)' },
  { dx: 24, dy: -38, rot: 20, delayMs: 10, shape: 'bar', color: 'var(--accent-primary)' },
  { dx: 54, dy: -22, rot: 40, delayMs: 30, shape: 'dot', color: 'var(--accent-highlight)' },
  { dx: 42, dy: 14, rot: 54, delayMs: 42, shape: 'bar', color: 'var(--accent-highlight)' },
  { dx: -38, dy: 20, rot: -42, delayMs: 36, shape: 'dot', color: 'var(--semantic-correct)' },
];

function getParticlesForTier(tier: RewardTier): ParticleSpec[] {
  if (tier === 'perfect') return [...GREAT_PARTICLES, ...AWESOME_EXTRA_PARTICLES, ...PERFECT_EXTRA_PARTICLES];
  if (tier === 'awesome') return [...GREAT_PARTICLES, ...AWESOME_EXTRA_PARTICLES];
  if (tier === 'great') return GREAT_PARTICLES;
  return [];
}

function getLegacyScoreColor(scoreValue: number | null): string {
  if (scoreValue === null) return 'var(--text-primary)';
  if (scoreValue >= 80) return 'var(--semantic-correct)';
  if (scoreValue >= 55) return 'var(--semantic-close)';
  return 'var(--semantic-missed)';
}

function resolveSubCopy(
  locale: UiLocale,
  scoreValue: number | null,
  showVisualRewards: boolean,
  evaluation: RewardEvaluation | null,
): string {
  if (scoreValue === null) return t(locale, 'audioReadyLabel');
  if (!showVisualRewards || !evaluation) {
    if (scoreValue >= 85) return t(locale, 'cadenceStrong');
    return scoreValue >= 65 ? t(locale, 'cadenceSolid') : t(locale, 'cadenceRetry');
  }
  if (evaluation.voiceClip === 'unbelievable') return t(locale, 'rewardSubUnbelievable');
  return t(locale, REWARD_TIER_META[evaluation.tier].subKey);
}

const RewardParticleBurst: React.FC<{ attemptToken: number; particles: ParticleSpec[] }> = ({
  attemptToken,
  particles,
}) => {
  if (particles.length === 0) return null;
  return (
    <div
      key={`burst-${attemptToken}`}
      aria-hidden="true"
      className="pointer-events-none absolute left-14 top-5 z-10 h-0 w-0 overflow-visible"
    >
      {particles.map((p, idx) => (
        <span
          key={idx}
          className="reward-particle"
          style={
            {
              '--dx': `${p.dx}px`,
              '--dy': `${p.dy}px`,
              '--rot': `${p.rot}deg`,
              animationDelay: `${p.delayMs}ms`,
              width: p.shape === 'bar' ? '4px' : '6px',
              height: p.shape === 'bar' ? '10px' : '6px',
              borderRadius: '999px',
              backgroundColor: p.color,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

const RewardHeadlineRow: React.FC<{
  locale: UiLocale;
  attemptToken: number;
  latestScore: ScoreResult | null;
  evaluation: RewardEvaluation | null;
  showVisualRewards: boolean;
}> = ({ locale, attemptToken, latestScore, evaluation, showVisualRewards }) => {
  if (!showVisualRewards || !evaluation) {
    return (
      <span className="truncate text-[13px] font-bold">
        {latestScore
          ? `${latestScore.matchedCount} / ${latestScore.totalCount} ${t(locale, 'wordsMatched')}`
          : t(locale, 'audioReadyLabel')}
      </span>
    );
  }

  const meta = REWARD_TIER_META[evaluation.tier];
  const Icon = meta.Icon;
  const tierLabel =
    evaluation.voiceClip === 'unbelievable' ? t(locale, 'rewardTierFlawless') : t(locale, meta.labelKey);

  return (
    <div
      key={`tier-${attemptToken}`}
      className={`flex flex-wrap items-center gap-1.5 ${evaluation.tier !== 'retry' ? 'reward-badge-pop' : ''}`}
    >
      <span
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
        style={{ backgroundColor: meta.iconBg, color: meta.headlineColor }}
      >
        <Icon className="h-3.5 w-3.5" weight="duotone" />
      </span>
      <span
        className="text-[16px] font-extrabold leading-none tracking-tight"
        style={{ color: meta.headlineColor }}
      >
        {tierLabel}
      </span>
      {latestScore && (
        <span
          className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
          style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
        >
          {latestScore.matchedCount}/{latestScore.totalCount}
        </span>
      )}
    </div>
  );
};

const RewardBannerControls: React.FC<{
  locale: UiLocale;
  attemptToken: number;
  evaluation: RewardEvaluation | null;
  showVisualRewards: boolean;
  soundEnabled: boolean;
  playbackRate: number;
  onToggleRewardSound: () => void;
}> = ({
  locale,
  attemptToken,
  evaluation,
  showVisualRewards,
  soundEnabled,
  playbackRate,
  onToggleRewardSound,
}) => {
  const soundTooltip = soundEnabled
    ? t(locale, 'rewardSoundMuteTooltip')
    : t(locale, 'rewardSoundUnmuteTooltip');
  const showCombo = showVisualRewards && evaluation && evaluation.comboStreak >= 2;

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {showCombo && (
        <span
          key={`combo-${attemptToken}-${evaluation.comboStreak}`}
          className={`font-mono-tabular inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-bold ${
            evaluation.isMilestone ? 'reward-badge-pop' : ''
          }`}
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: evaluation.isMilestone ? 'var(--accent-highlight)' : 'var(--semantic-correct)',
            color: evaluation.isMilestone ? 'var(--accent-highlight-ink)' : 'var(--semantic-correct)',
          }}
          title={`${t(locale, 'rewardComboLabel')} ${evaluation.comboStreak}x`}
        >
          <Fire className="h-3.5 w-3.5 shrink-0" weight="duotone" />
          <span>{evaluation.comboStreak}x</span>
        </span>
      )}

      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            onClick={onToggleRewardSound}
            aria-label={soundTooltip}
            aria-pressed={soundEnabled}
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: soundEnabled ? 'var(--accent-primary-ink)' : 'var(--text-muted)',
            }}
          >
            {soundEnabled ? (
              <SpeakerHigh className="h-3.5 w-3.5" weight="duotone" />
            ) : (
              <SpeakerSlash className="h-3.5 w-3.5" weight="duotone" />
            )}
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={6}
            className="radix-pop-content z-50 rounded-xl px-2.5 py-1 text-[11px]"
            style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
          >
            {soundTooltip}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>

      <span
        className="font-mono-tabular hidden h-7 items-center rounded-full border px-2 text-[11px] font-semibold sm:inline-flex"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        {playbackRate.toFixed(2).replace(/\.00$/, '.0')}x
      </span>
    </div>
  );
};

export const ScoreRewardBanner: React.FC<ScoreRewardBannerProps> = ({
  locale,
  latestScore,
  attemptToken,
  comboStreak,
  playbackRate,
  rewardFeedbackMode,
  onToggleRewardSound,
}) => {
  const scoreValue = latestScore?.score ?? null;
  const evaluation = scoreValue !== null ? evaluateReward(scoreValue, comboStreak) : null;
  const showVisualRewards = rewardFeedbackMode !== 'off' && evaluation !== null;
  const [burstActive, setBurstActive] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!showVisualRewards || !evaluation || evaluation.particleCount === 0 || reduced) {
      setBurstActive(false);
      return;
    }
    setBurstActive(true);
    const timer = setTimeout(() => setBurstActive(false), 560);
    return () => clearTimeout(timer);
  }, [attemptToken, showVisualRewards, evaluation?.particleCount]);

  const tierMeta = showVisualRewards && evaluation ? REWARD_TIER_META[evaluation.tier] : null;
  const scoreColor = tierMeta ? tierMeta.scoreColor : getLegacyScoreColor(scoreValue);
  const particles = burstActive && evaluation ? getParticlesForTier(evaluation.tier) : [];
  const isPositiveTier = Boolean(showVisualRewards && evaluation && evaluation.tier !== 'retry');
  const isCelebrateTier = Boolean(
    evaluation && (evaluation.tier === 'perfect' || evaluation.tier === 'awesome' || evaluation.tier === 'great'),
  );
  const mascotMood = isCelebrateTier ? 'cheer' : 'encourage';
  const mascotAnim = isCelebrateTier ? 'celebrate' : 'encourage';

  return (
    <div
      key={`banner-${attemptToken}`}
      className={`relative flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 ${
        isPositiveTier ? 'reward-score-settle' : ''
      }`}
      style={{
        backgroundColor: tierMeta ? tierMeta.cardBg : 'var(--bg-subtle)',
        borderColor: tierMeta ? tierMeta.cardBorder : 'var(--border-subtle)',
      }}
    >
      <RewardParticleBurst attemptToken={attemptToken} particles={particles} />

      <div className="flex min-w-0 items-center gap-2">
        {showVisualRewards && evaluation && (
          <ShadoloMascot
            key={`mascot-${attemptToken}-${mascotMood}`}
            mood={mascotMood}
            size="sm"
            animate={mascotAnim}
            showEmotes={isCelebrateTier}
            className="-my-1 shrink-0"
          />
        )}
        <span
          className="font-mono-tabular shrink-0 text-[26px] font-extrabold leading-none tracking-tight"
          style={{ color: scoreColor }}
        >
          {scoreValue !== null ? `${scoreValue}%` : 'A/B'}
        </span>

        <div className="flex min-w-0 flex-col gap-0.5">
          <RewardHeadlineRow
            locale={locale}
            attemptToken={attemptToken}
            latestScore={latestScore}
            evaluation={evaluation}
            showVisualRewards={showVisualRewards}
          />
          <span className="truncate text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {resolveSubCopy(locale, scoreValue, showVisualRewards, evaluation)}
          </span>
        </div>
      </div>

      <RewardBannerControls
        locale={locale}
        attemptToken={attemptToken}
        evaluation={evaluation}
        showVisualRewards={showVisualRewards}
        soundEnabled={rewardFeedbackMode === 'full'}
        playbackRate={playbackRate}
        onToggleRewardSound={onToggleRewardSound}
      />
    </div>
  );
};

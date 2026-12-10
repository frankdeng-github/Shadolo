import React, { useEffect, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  Award,
  Check,
  Flame,
  RotateCcw,
  Sparkles,
  TrendingUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RewardFeedbackMode, ScoreResult, UiLocale } from '../../../core/types';
import { t } from '../../../core/i18n';
import { evaluateReward, type RewardTier } from '../../../core/rewards';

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

const AWESOME_PARTICLES: ParticleSpec[] = [
  { dx: -34, dy: -22, rot: -28, delayMs: 0, shape: 'bar', color: 'var(--semantic-correct)' },
  { dx: -16, dy: -32, rot: -12, delayMs: 20, shape: 'dot', color: 'var(--accent-source)' },
  { dx: 8, dy: -34, rot: 14, delayMs: 10, shape: 'bar', color: 'var(--semantic-correct)' },
  { dx: 30, dy: -26, rot: 32, delayMs: 30, shape: 'dot', color: 'var(--reward-gold)' },
  { dx: 44, dy: -8, rot: 46, delayMs: 25, shape: 'bar', color: 'var(--semantic-correct)' },
  { dx: -40, dy: -2, rot: -48, delayMs: 35, shape: 'dot', color: 'var(--accent-source)' },
  { dx: 24, dy: 14, rot: 22, delayMs: 40, shape: 'dot', color: 'var(--semantic-correct)' },
  { dx: -22, dy: 14, rot: -20, delayMs: 15, shape: 'bar', color: 'var(--reward-gold)' },
];

const PERFECT_EXTRA_PARTICLES: ParticleSpec[] = [
  { dx: -46, dy: -16, rot: -38, delayMs: 18, shape: 'bar', color: 'var(--reward-gold)' },
  { dx: -6, dy: -38, rot: -6, delayMs: 28, shape: 'bar', color: 'var(--reward-gold)' },
  { dx: 20, dy: -34, rot: 20, delayMs: 12, shape: 'bar', color: 'var(--accent-source)' },
  { dx: 48, dy: -18, rot: 40, delayMs: 32, shape: 'dot', color: 'var(--reward-gold)' },
  { dx: 38, dy: 10, rot: 54, delayMs: 45, shape: 'bar', color: 'var(--reward-gold)' },
  { dx: -34, dy: 18, rot: -42, delayMs: 38, shape: 'dot', color: 'var(--semantic-correct)' },
];

function getTierStyles(tier: RewardTier): {
  scoreColor: string;
  badgeColor: string;
  badgeBg: string;
  badgeBorder: string;
} {
  switch (tier) {
    case 'perfect':
      return {
        scoreColor: 'var(--semantic-correct)',
        badgeColor: 'var(--reward-gold)',
        badgeBg: 'var(--reward-gold-soft)',
        badgeBorder: 'var(--reward-gold)',
      };
    case 'awesome':
      return {
        scoreColor: 'var(--semantic-correct)',
        badgeColor: 'var(--semantic-correct)',
        badgeBg: 'var(--semantic-correct-soft)',
        badgeBorder: 'var(--semantic-correct)',
      };
    case 'great':
      return {
        scoreColor: 'var(--accent-source)',
        badgeColor: 'var(--accent-source)',
        badgeBg: 'var(--accent-source-soft)',
        badgeBorder: 'var(--accent-source)',
      };
    case 'good':
      return {
        scoreColor: 'var(--semantic-close)',
        badgeColor: 'var(--semantic-close)',
        badgeBg: 'var(--semantic-close-soft)',
        badgeBorder: 'var(--semantic-close)',
      };
    case 'retry':
      return {
        scoreColor: 'var(--semantic-missed)',
        badgeColor: 'var(--semantic-missed)',
        badgeBg: 'var(--semantic-missed-soft)',
        badgeBorder: 'var(--border-subtle)',
      };
  }
}

function getTierIcon(tier: RewardTier): React.ReactNode {
  switch (tier) {
    case 'perfect':
      return <Award className="h-3 w-3 shrink-0" strokeWidth={2.2} />;
    case 'awesome':
      return <Sparkles className="h-3 w-3 shrink-0" strokeWidth={2.1} />;
    case 'great':
      return <TrendingUp className="h-3 w-3 shrink-0" strokeWidth={2.1} />;
    case 'good':
      return <Check className="h-3 w-3 shrink-0" strokeWidth={2.4} />;
    case 'retry':
      return <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={2} />;
  }
}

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
    if (!showVisualRewards || !evaluation || evaluation.particleCount === 0) {
      setBurstActive(false);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      setBurstActive(false);
      return;
    }

    setBurstActive(true);
    const timer = setTimeout(() => setBurstActive(false), 540);
    return () => clearTimeout(timer);
  }, [attemptToken, showVisualRewards, evaluation?.particleCount]);

  const legacyScoreColor =
    scoreValue === null
      ? 'var(--text-primary)'
      : scoreValue >= 80
        ? 'var(--semantic-correct)'
        : scoreValue >= 55
          ? 'var(--semantic-close)'
          : 'var(--semantic-missed)';

  const tierStyles =
    showVisualRewards && evaluation ? getTierStyles(evaluation.tier) : null;
  const scoreColor = tierStyles ? tierStyles.scoreColor : legacyScoreColor;

  const tierLabel = (() => {
    if (!evaluation) return '';
    if (evaluation.isFlawless) return t(locale, 'rewardTierFlawless');
    switch (evaluation.tier) {
      case 'perfect':
        return t(locale, 'rewardTierPerfect');
      case 'awesome':
        return t(locale, 'rewardTierAwesome');
      case 'great':
        return t(locale, 'rewardTierGreat');
      case 'good':
        return t(locale, 'rewardTierGood');
      case 'retry':
        return t(locale, 'rewardTierRetry');
    }
  })();

  const subCopy = (() => {
    if (scoreValue === null) return t(locale, 'audioReadyLabel');
    if (!showVisualRewards || !evaluation) {
      return scoreValue >= 85
        ? t(locale, 'cadenceStrong')
        : scoreValue >= 65
          ? t(locale, 'cadenceSolid')
          : t(locale, 'cadenceRetry');
    }
    switch (evaluation.tier) {
      case 'perfect':
        return t(locale, 'rewardSubPerfect');
      case 'awesome':
        return t(locale, 'rewardSubAwesome');
      case 'great':
        return t(locale, 'rewardSubGreat');
      case 'good':
        return t(locale, 'rewardSubGood');
      case 'retry':
        return t(locale, 'rewardSubRetry');
    }
  })();

  const particles =
    burstActive && evaluation
      ? evaluation.tier === 'perfect'
        ? [...AWESOME_PARTICLES, ...PERFECT_EXTRA_PARTICLES]
        : AWESOME_PARTICLES
      : [];

  const soundEnabled = rewardFeedbackMode === 'full';

  return (
    <div className="relative flex items-center justify-between gap-2 px-0.5">
      {/* One-shot GPU-composited acoustic particle burst (80%+) */}
      {particles.length > 0 && (
        <div
          key={`burst-${attemptToken}`}
          aria-hidden="true"
          className="pointer-events-none absolute left-9 top-4 z-10 h-0 w-0 overflow-visible"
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
                  width: p.shape === 'bar' ? '3px' : '4.5px',
                  height: p.shape === 'bar' ? '8px' : '4.5px',
                  borderRadius: '999px',
                  backgroundColor: p.color,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      <div className="flex min-w-0 items-center gap-2.5">
        <span
          key={`score-${attemptToken}`}
          className={`font-mono-tabular shrink-0 text-[34px] font-bold leading-none tracking-tight ${
            showVisualRewards && evaluation && evaluation.tier !== 'retry'
              ? 'reward-score-settle'
              : ''
          }`}
          style={{ color: scoreColor }}
        >
          {scoreValue !== null ? `${scoreValue}%` : 'A/B'}
        </span>

        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {showVisualRewards && evaluation && tierStyles && (
              <span
                key={`tier-${attemptToken}`}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold leading-none tracking-wide uppercase ${
                  evaluation.tier !== 'retry' ? 'reward-badge-pop' : ''
                }`}
                style={{
                  backgroundColor: tierStyles.badgeBg,
                  borderColor: tierStyles.badgeBorder,
                  color: tierStyles.badgeColor,
                }}
              >
                {getTierIcon(evaluation.tier)}
                <span>{tierLabel}</span>
              </span>
            )}

            <span className="truncate text-[12.5px] font-semibold">
              {latestScore
                ? `${latestScore.matchedCount} / ${latestScore.totalCount} ${t(locale, 'wordsMatched')}`
                : t(locale, 'audioReadyLabel')}
            </span>
          </div>

          <span className="truncate text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            {subCopy}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {/* Combo Streak Pill (visible at 2x+) */}
        {showVisualRewards && evaluation && evaluation.comboStreak >= 2 && (
          <span
            key={`combo-${attemptToken}-${evaluation.comboStreak}`}
            className={`font-mono-tabular inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold ${
              evaluation.isMilestone ? 'reward-badge-pop' : ''
            }`}
            style={{
              backgroundColor: evaluation.isMilestone
                ? 'var(--reward-gold-soft)'
                : 'var(--semantic-correct-soft)',
              borderColor: evaluation.isMilestone
                ? 'var(--reward-gold)'
                : 'var(--semantic-correct)',
              color: evaluation.isMilestone
                ? 'var(--reward-gold)'
                : 'var(--semantic-correct)',
            }}
            title={`${t(locale, 'rewardComboLabel')} ${evaluation.comboStreak}x`}
          >
            <Flame className="h-3 w-3 shrink-0" strokeWidth={2.2} />
            <span>{evaluation.comboStreak}x</span>
          </span>
        )}

        {/* Quick 1-click Reward Sound Toggle (Full <-> Visual) */}
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              onClick={onToggleRewardSound}
              aria-label={
                soundEnabled
                  ? t(locale, 'rewardSoundMuteTooltip')
                  : t(locale, 'rewardSoundUnmuteTooltip')
              }
              aria-pressed={soundEnabled}
              className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: soundEnabled ? 'var(--text-secondary)' : 'var(--text-muted)',
              }}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.9} />
              ) : (
                <VolumeX className="h-3.5 w-3.5" strokeWidth={1.9} />
              )}
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
            >
              {soundEnabled
                ? t(locale, 'rewardSoundMuteTooltip')
                : t(locale, 'rewardSoundUnmuteTooltip')}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <span
          className="font-mono-tabular inline-flex h-7 items-center rounded-lg border px-2 text-[11.5px]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {playbackRate.toFixed(2).replace(/\.00$/, '.0')}x
        </span>
      </div>
    </div>
  );
};

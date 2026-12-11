import React, { useEffect, useRef, useState } from 'react';
import { Flame, Gift } from '@phosphor-icons/react';
import type { UiLocale } from '../../core/types';
import {
  DAILY_GOAL_SENTENCES,
  isStreakAtRisk,
  type CheckinRewardsState,
} from '../../core/checkin-rewards';

export type MascotMood = 'wave' | 'listen' | 'cheer' | 'encourage';
export type MascotSize = 'sm' | 'md' | 'lg' | 'xl';
export type MascotAnimation =
  | 'none'
  | 'pop'
  | 'float'
  | 'breathe'
  | 'groove'
  | 'celebrate'
  | 'encourage'
  | 'poke';

interface ShadoloMascotProps {
  mood: MascotMood;
  size?: MascotSize;
  animate?: MascotAnimation;
  showEmotes?: boolean;
  alt?: string;
  className?: string;
  onClick?: () => void;
}

const SIZE_PX: Record<MascotSize, string> = {
  sm: 'h-14 w-14',
  md: 'h-[72px] w-[72px]',
  lg: 'h-[88px] w-[88px]',
  xl: 'h-28 w-28',
};

const ANIM_CLASS: Record<MascotAnimation, string> = {
  none: '',
  pop: 'mascot-pop',
  float: 'mascot-breathe',
  breathe: 'mascot-breathe',
  groove: 'mascot-groove',
  celebrate: 'mascot-celebrate',
  encourage: 'mascot-encourage',
  poke: 'mascot-poke-hop',
};

const DEFAULT_ALT: Record<MascotMood, string> = {
  wave: 'Shadolo mascot Lolo waving hello',
  listen: 'Shadolo mascot Lolo listening attentively',
  cheer: 'Shadolo mascot Lolo cheering',
  encourage: 'Shadolo mascot Lolo cheering you on',
};

export function resolveMascotAsset(mood: MascotMood): string {
  const rel = `mascot/${mood}.webp`;
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(rel);
  }
  return `/${rel}`;
}

interface EmoteSpec {
  glyph: string;
  pos: string;
  color: string;
  delay: string;
  size: string;
}

const EMOTES_BY_MOOD: Record<MascotMood, EmoteSpec[]> = {
  wave: [
    { glyph: '♪', pos: '-left-0.5 top-1', color: 'var(--accent-primary)', delay: '0ms', size: 'text-[11px]' },
    { glyph: '✦', pos: 'right-0 top-0', color: 'var(--accent-highlight)', delay: '700ms', size: 'text-[10px]' },
  ],
  listen: [
    { glyph: '♪', pos: '-right-0.5 top-1', color: 'var(--accent-primary)', delay: '0ms', size: 'text-[12px]' },
    { glyph: '♫', pos: 'left-0 top-2.5', color: 'var(--accent-primary-ink)', delay: '650ms', size: 'text-[10px]' },
  ],
  cheer: [
    { glyph: '✦', pos: '-left-0.5 top-0', color: 'var(--accent-highlight)', delay: '0ms', size: 'text-[12px]' },
    { glyph: '✧', pos: '-right-0.5 top-1', color: 'var(--accent-primary)', delay: '380ms', size: 'text-[11px]' },
    { glyph: '★', pos: 'right-1 -top-1', color: 'var(--accent-highlight)', delay: '820ms', size: 'text-[9px]' },
  ],
  encourage: [
    { glyph: '✦', pos: 'right-0 top-0.5', color: 'var(--accent-record)', delay: '0ms', size: 'text-[10px]' },
    { glyph: '♪', pos: 'left-0 top-1.5', color: 'var(--accent-highlight)', delay: '750ms', size: 'text-[10px]' },
  ],
};

/**
 * Q-version chibi mascot "Lolo" with expressive GPU-composited motion & ambient anime emotes.
 */
export const ShadoloMascot: React.FC<ShadoloMascotProps> = ({
  mood,
  size = 'md',
  animate = 'breathe',
  showEmotes = false,
  alt,
  className = '',
  onClick,
}) => {
  const animClass = ANIM_CLASS[animate];
  const emotes = showEmotes ? EMOTES_BY_MOOD[mood] : [];
  const sprite = (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${className}`.trim()}>
      {emotes.map((em, idx) => (
        <span
          key={`${mood}-${idx}`}
          aria-hidden="true"
          className={`mascot-emote ${em.pos} ${em.size}`}
          style={{ color: em.color, animationDelay: em.delay }}
        >
          {em.glyph}
        </span>
      ))}
      <img
        src={resolveMascotAsset(mood)}
        alt={alt ?? DEFAULT_ALT[mood]}
        draggable={false}
        decoding="async"
        className={`mascot-sticker select-none object-contain ${SIZE_PX[size]} ${animClass}`.trim()}
      />
    </span>
  );

  if (!onClick) return sprite;

  return (
    <button
      type="button"
      data-sfx="mascot"
      onClick={onClick}
      aria-label={alt ?? DEFAULT_ALT[mood]}
      className="tactile-btn mascot-interactive inline-flex shrink-0 items-center justify-center rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
    >
      {sprite}
    </button>
  );
};

const MASCOT_POKE_LINES_ZH = [
  '嘿嘿，开口跟读每句都能拿 +5~8 积分哦！',
  '别怕读错，多练一遍语流就顺啦 ✨',
  '攒够 60 积分就能换 1 天免费 Pro 时长！',
  '按住 Shift + Space 随时开口跟读～',
] as const;

const MASCOT_POKE_LINES_EN = [
  'Every spoken sentence earns +5–8 pts!',
  'No pressure — every take builds rhythm ✨',
  '60 points unlocks a free 1-Day Pro Pass!',
  'Hold Shift + Space anytime for Push-to-Talk!',
] as const;

function resolveDynamicCompanionState(
  locale: UiLocale,
  checkin: CheckinRewardsState | undefined,
): { mood: MascotMood; animate: MascotAnimation; line: string } {
  const isEn = locale === 'en';
  if (!checkin) {
    return {
      mood: 'wave',
      animate: 'breathe',
      line: isEn ? 'Ready for a cozy shadowing warm-up?' : '今天也一起轻松跟读两句吧～',
    };
  }
  if (checkin.todaySentences >= DAILY_GOAL_SENTENCES && !checkin.dailyGoalClaimed) {
    return {
      mood: 'cheer',
      animate: 'celebrate',
      line: isEn
        ? 'Daily 5-sentence goal done! Claim +20 pts chest!'
        : '今日 5 句目标达成！点右侧领 +20 积分宝箱 ✨',
    };
  }
  if (checkin.todaySentences >= DAILY_GOAL_SENTENCES) {
    return {
      mood: 'cheer',
      animate: 'breathe',
      line: isEn
        ? `${checkin.streakDays}d streak lit! Keep earning pts toward Pro.`
        : `连胜 ${checkin.streakDays} 天达成！继续跟读还能攒 Pro 积分～`,
    };
  }
  if (isStreakAtRisk(checkin)) {
    return {
      mood: 'encourage',
      animate: 'encourage',
      line: isEn
        ? `Keep your ${checkin.streakDays}-day streak alive — check in now!`
        : `已连胜 ${checkin.streakDays} 天，今天快打卡保住火焰！`,
    };
  }
  if (checkin.checkedInToday) {
    const left = Math.max(1, DAILY_GOAL_SENTENCES - checkin.todaySentences);
    return {
      mood: 'listen',
      animate: 'groove',
      line: isEn
        ? `Checked in! ${left} more take${left > 1 ? 's' : ''} for +20 pts chest.`
        : `今日已打卡！再跟读 ${left} 句即可解锁 +20 积分宝箱～`,
    };
  }
  return {
    mood: 'wave',
    animate: 'breathe',
    line: isEn
      ? 'Check in today for +10 pts — 60 pts = Free Pro!'
      : '今天还没打卡哦～签到立得 +10 积分，可换 Pro 时长！',
  };
}

/**
 * Interactive Lolo companion card for Home / Landing that reacts live to check-in & streak state.
 */
export const MascotGreetingBadge: React.FC<{
  locale: UiLocale;
  checkinState?: CheckinRewardsState;
  size?: MascotSize;
  onOpenCheckin?: () => void;
}> = ({ locale, checkinState, size = 'md', onOpenCheckin }) => {
  const isEn = locale === 'en';
  const [pokeCount, setPokeCount] = useState(0);
  const [poked, setPoked] = useState(false);
  const pokeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
    };
  }, []);

  const dynamic = resolveDynamicCompanionState(locale, checkinState);
  const pokeLines = isEn ? MASCOT_POKE_LINES_EN : MASCOT_POKE_LINES_ZH;
  const displayLine = poked ? pokeLines[(pokeCount - 1) % pokeLines.length]! : dynamic.line;
  const activeMood: MascotMood = poked ? 'cheer' : dynamic.mood;
  const activeAnim: MascotAnimation = poked ? 'poke' : dynamic.animate;

  const handlePoke = () => {
    setPokeCount((prev) => prev + 1);
    setPoked(true);
    if (pokeTimerRef.current !== null) window.clearTimeout(pokeTimerRef.current);
    pokeTimerRef.current = window.setTimeout(() => setPoked(false), 1800);
  };

  const hasGoalChestReady =
    Boolean(checkinState && checkinState.todaySentences >= DAILY_GOAL_SENTENCES && !checkinState.dailyGoalClaimed);
  const needsCheckin = Boolean(checkinState && !checkinState.checkedInToday);

  return (
    <div
      className="space-y-2 rounded-2xl px-2.5 py-2"
      style={{ backgroundColor: 'var(--bg-subtle)' }}
    >
      <div className="flex items-center gap-2.5">
        <ShadoloMascot
          key={poked ? `poke-${pokeCount}` : `mood-${activeMood}-${activeAnim}`}
          mood={activeMood}
          size={size}
          animate={activeAnim}
          showEmotes
          alt={isEn ? 'Tap Lolo for a cheer' : '点一点洛洛打气'}
          onClick={handlePoke}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-1.5 text-[10.5px] font-bold">
            <span style={{ color: 'var(--accent-primary-ink)' }}>
              {isEn ? 'Lolo · Study Buddy' : '洛洛 · 跟读伙伴'}
            </span>
            {checkinState && (
              <span
                className="font-mono-tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]"
                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--accent-highlight-ink)' }}
              >
                <Flame className="h-3 w-3" weight="fill" style={{ color: 'var(--accent-highlight)' }} />
                <span>{checkinState.pointsBalance} {isEn ? 'pts' : '分'}</span>
              </span>
            )}
          </div>
          <div
            className="inline-flex max-w-full items-center rounded-2xl rounded-tl-md border px-2.5 py-1.5 text-[12px] font-semibold leading-snug"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'color-mix(in srgb, var(--accent-primary) 28%, transparent)',
              color: 'var(--text-primary)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <span>{displayLine}</span>
          </div>
        </div>
      </div>

      {checkinState && onOpenCheckin && (
        <div className="flex items-center justify-between gap-2 border-t pt-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex min-w-0 items-center gap-2 text-[11px] font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
            <span>
              {isEn
                ? `Today ${checkinState.todaySentences}/${DAILY_GOAL_SENTENCES}`
                : `今日 ${checkinState.todaySentences}/${DAILY_GOAL_SENTENCES} 句`}
            </span>
            <span>·</span>
            <span>
              {isEn ? `${checkinState.streakDays}d streak` : `连胜 ${checkinState.streakDays} 天`}
            </span>
          </div>
          <button
            type="button"
            data-sfx="reward"
            onClick={onOpenCheckin}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              hasGoalChestReady || needsCheckin ? 'q-button-highlight' : 'tactile-btn'
            }`}
            style={
              hasGoalChestReady || needsCheckin
                ? { borderRadius: '999px', boxShadow: '0 2px 0 var(--accent-highlight-shade)' }
                : {
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--accent-primary-ink)',
                    border: '1px solid var(--border-subtle)',
                  }
            }
          >
            <Gift className="h-3.5 w-3.5" weight="duotone" />
            <span>
              {hasGoalChestReady
                ? isEn ? 'Claim +20' : '领宝箱 +20'
                : needsCheckin
                  ? isEn ? 'Check In +10' : '打卡 +10'
                  : isEn ? 'Redeem Pro' : '积分换 Pro'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

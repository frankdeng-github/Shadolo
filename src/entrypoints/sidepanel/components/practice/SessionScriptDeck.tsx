import React, { useEffect, useRef } from 'react';
import { Flame, ListMusic } from 'lucide-react';
import { isVideoSegmentAudio, type ShadowUnit, type UiLocale } from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { getRewardTier, summarizeSessionScores } from '../../../../core/rewards';
import { formatMs, getAvgScorePillStyle, getTierPillStyle } from './practiceHelpers';

interface SessionScriptDeckProps {
  locale: UiLocale;
  sessionId: string | null;
  units: ShadowUnit[];
  currentIndex: number;
  scoresByIndex: Record<number, number>;
  comboStreak: number;
  bestComboStreak: number;
  blindMasked: boolean;
  isComparing: boolean;
  onJumpToUnit: (index: number) => void;
}

const ComboBadge: React.FC<{ comboStreak: number; bestComboStreak: number }> = ({
  comboStreak,
  bestComboStreak,
}) => {
  if (comboStreak >= 1) {
    const isHot = comboStreak >= 3;
    return (
      <span
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold"
        style={{
          backgroundColor: isHot ? 'var(--reward-gold-soft)' : 'var(--semantic-correct-soft)',
          color: isHot ? 'var(--reward-gold)' : 'var(--semantic-correct)',
        }}
      >
        <Flame className="h-3 w-3 shrink-0" strokeWidth={2.2} />
        <span>{comboStreak}x</span>
      </span>
    );
  }
  if (bestComboStreak >= 2) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5"
        style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
      >
        <Flame className="h-3 w-3 shrink-0" />
        <span>Best {bestComboStreak}x</span>
      </span>
    );
  }
  return null;
};

const ScriptRow: React.FC<{
  locale: UiLocale;
  unit: ShadowUnit;
  idx: number;
  currentIndex: number;
  unitScore: number | undefined;
  blindMasked: boolean;
  isComparing: boolean;
  activeRowRef: React.RefObject<HTMLButtonElement | null>;
  onJumpToUnit: (index: number) => void;
}> = ({
  locale,
  unit,
  idx,
  currentIndex,
  unitScore,
  blindMasked,
  isComparing,
  activeRowRef,
  onJumpToUnit,
}) => {
  const isActive = idx === currentIndex;
  const isNextUp = idx === currentIndex + 1;
  const hasScore = typeof unitScore === 'number';
  const hideLine = isActive && blindMasked && !isComparing;
  const pillStyle = hasScore ? getTierPillStyle(getRewardTier(unitScore)) : null;
  const lineColor = isActive
    ? 'var(--text-primary)'
    : idx < currentIndex
      ? 'var(--text-secondary)'
      : 'var(--text-primary)';

  return (
    <button
      ref={isActive ? activeRowRef : null}
      type="button"
      onClick={() => onJumpToUnit(idx)}
      className="hover-surface relative flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors"
      style={{ backgroundColor: isActive ? 'var(--accent-source-soft)' : 'transparent' }}
    >
      {isActive && (
        <span
          aria-hidden="true"
          className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full"
          style={{ backgroundColor: 'var(--accent-source)' }}
        />
      )}
      <span
        className="font-mono-tabular mt-0.5 w-6 shrink-0 text-[11px] font-medium"
        style={{ color: isActive ? 'var(--accent-source)' : 'var(--text-muted)' }}
      >
        {String(idx + 1).padStart(2, '0')}
      </span>

      <div className="min-w-0 flex-1">
        <p
          className={`text-[13px] leading-snug break-words ${isActive ? 'font-semibold' : 'font-normal'} ${
            hideLine ? 'select-none blur-[5px]' : ''
          }`}
          style={{ color: lineColor }}
        >
          {unit.text}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {isActive && (
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
            style={{ backgroundColor: 'var(--accent-source)', color: '#FFFFFF' }}
          >
            {t(locale, 'sessionCurrentTag')}
          </span>
        )}
        {!isActive && isNextUp && !hasScore && (
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-medium"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            {t(locale, 'sessionNextUpLabel')}
          </span>
        )}
        {hasScore && pillStyle ? (
          <span
            className="font-mono-tabular rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
            style={pillStyle}
          >
            {unitScore}%
          </span>
        ) : isVideoSegmentAudio(unit.audio) ? (
          <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {formatMs(unit.audio.startMs)}
          </span>
        ) : null}
      </div>
    </button>
  );
};

export const SessionScriptDeck: React.FC<SessionScriptDeckProps> = ({
  locale,
  sessionId,
  units,
  currentIndex,
  scoresByIndex,
  comboStreak,
  bestComboStreak,
  blindMasked,
  isComparing,
  onJumpToUnit,
}) => {
  const activeScriptRowRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = activeScriptRowRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [currentIndex, sessionId]);

  if (units.length === 0) return null;

  const sessionSummary = summarizeSessionScores(scoresByIndex, bestComboStreak);
  const progressRatio = Math.min(1, sessionSummary.attemptedCount / units.length);

  return (
    <div
      className="flex min-h-[180px] flex-1 flex-col overflow-hidden rounded-xl border"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div
        className="shrink-0 space-y-2 border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11.5px] font-semibold">
            <ListMusic className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-source)' }} />
            <span>{t(locale, 'sessionScriptTitle')}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[11px]">
            <span
              className="rounded-md px-1.5 py-0.5 font-medium"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              {t(locale, 'sessionProgressLabel')} {sessionSummary.attemptedCount}/{units.length}
            </span>

            {sessionSummary.averageScore !== null && (
              <span
                className="rounded-md px-1.5 py-0.5 font-semibold"
                style={getAvgScorePillStyle(sessionSummary.averageScore)}
              >
                {t(locale, 'sessionAvgLabel')} {sessionSummary.averageScore}%
              </span>
            )}

            <ComboBadge
              comboStreak={comboStreak}
              bestComboStreak={sessionSummary.bestComboStreak}
            />
          </div>
        </div>

        <div className="h-1 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div
            className="countdown-bar-fill h-full w-full rounded-full"
            style={{
              backgroundColor: 'var(--accent-source)',
              transform: `scaleX(${Math.max(0.02, progressRatio)})`,
              transition: 'transform 220ms var(--ease-out)',
            }}
          />
        </div>
      </div>

      <div className="studio-scroll flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
        {units.map((unit, idx) => (
          <ScriptRow
            key={unit.id}
            locale={locale}
            unit={unit}
            idx={idx}
            currentIndex={currentIndex}
            unitScore={scoresByIndex[idx]}
            blindMasked={blindMasked}
            isComparing={isComparing}
            activeRowRef={activeScriptRowRef}
            onJumpToUnit={onJumpToUnit}
          />
        ))}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { isVideoSegmentAudio, type ShadowUnit, type UiLocale } from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { ShadoloMascot } from '../../../shared/ShadoloMascot';

export function getScorePillStyle(score: number): { backgroundColor: string; color: string } {
  if (score >= 80) {
    return { backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' };
  }
  if (score >= 55) {
    return { backgroundColor: 'var(--semantic-close-soft)', color: 'var(--semantic-close)' };
  }
  return { backgroundColor: 'var(--semantic-missed-soft)', color: 'var(--semantic-missed)' };
}

interface QueueViewProps {
  locale: UiLocale;
  units: ShadowUnit[];
  currentIndex: number;
  scoresByIndex: Record<number, number>;
  onJumpTo: (index: number) => void;
}

export const QueueView: React.FC<QueueViewProps> = ({
  locale,
  units,
  currentIndex,
  scoresByIndex,
  onJumpTo,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return units.map((unit, idx) => ({ unit, idx }));
    return units
      .map((unit, idx) => ({ unit, idx }))
      .filter(({ unit }) => unit.text.toLowerCase().includes(q));
  }, [units, query]);

  if (units.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <ShadoloMascot mood="listen" size="xl" animate="float" className="mb-3" />
        <p className="text-[14.5px] font-bold">{t(locale, 'noQueueTitle')}</p>
        <p className="mt-1.5 max-w-[260px] text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'noQueueDesc')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3.5 pb-2 pt-1">
        <div
          className="flex items-center gap-2 rounded-full border px-3 py-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <MagnifyingGlass className="h-4 w-4 shrink-0" weight="duotone" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`${t(locale, 'searchQueuePlaceholder')} (${units.length})`}
            className="w-full bg-transparent text-[13px] outline-none"
          />
        </div>
      </div>

      <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 pb-4 pt-1">
        {filtered.map(({ unit, idx }) => {
          const isCurrent = idx === currentIndex;
          const score = scoresByIndex[idx];
          return (
            <button
              key={unit.id}
              type="button"
              onClick={() => onJumpTo(idx)}
              className={`tactile-btn flex w-full flex-col gap-1.5 p-3.5 text-left ${
                isCurrent ? 'q-card-focus' : 'q-card hover-border'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                <span
                  className="rounded-full px-2 py-0.5 font-bold"
                  style={{
                    backgroundColor: isCurrent ? 'var(--accent-primary-soft)' : 'var(--bg-subtle)',
                    color: isCurrent ? 'var(--accent-primary-ink)' : 'var(--text-secondary)',
                  }}
                >
                  #{String(idx + 1).padStart(2, '0')}
                  {isVideoSegmentAudio(unit.audio) &&
                    ` · ${Math.floor(unit.audio.startMs / 60000)}:${String(
                      Math.floor((unit.audio.startMs % 60000) / 1000),
                    ).padStart(2, '0')}`}
                </span>
                {score !== undefined && (
                  <span className="rounded-full px-2 py-0.5 font-bold" style={getScorePillStyle(score)}>
                    {score}%
                  </span>
                )}
              </div>
              <p className="line-clamp-3 text-[13.5px] font-medium leading-relaxed">{unit.text}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
};

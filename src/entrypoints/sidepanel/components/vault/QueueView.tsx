import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { isVideoSegmentAudio, type ShadowUnit, type UiLocale } from '../../../../core/types';
import { t } from '../../../../core/i18n';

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
        <p className="text-[14px] font-medium">{t(locale, 'noQueueTitle')}</p>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
          {t(locale, 'noQueueDesc')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b px-3.5 py-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <div
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`${t(locale, 'searchQueuePlaceholder')} (${units.length})`}
            className="w-full bg-transparent text-[13px] outline-none"
          />
        </div>
      </div>

      <div className="studio-scroll flex-1 space-y-2 overflow-y-auto px-3.5 py-3">
        {filtered.map(({ unit, idx }) => {
          const isCurrent = idx === currentIndex;
          const score = scoresByIndex[idx];
          return (
            <button
              key={unit.id}
              type="button"
              onClick={() => onJumpTo(idx)}
              className="tactile-btn hover-border flex w-full flex-col gap-1.5 rounded-xl border p-3 text-left"
              style={{
                backgroundColor: isCurrent ? 'var(--accent-source-soft)' : 'var(--bg-surface)',
                borderColor: isCurrent ? 'var(--accent-source)' : 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                <span style={{ color: isCurrent ? 'var(--accent-source)' : 'var(--text-secondary)' }}>
                  #{String(idx + 1).padStart(2, '0')}
                  {isVideoSegmentAudio(unit.audio) &&
                    ` · ${Math.floor(unit.audio.startMs / 60000)}:${String(
                      Math.floor((unit.audio.startMs % 60000) / 1000),
                    ).padStart(2, '0')}`}
                </span>
                {score !== undefined && (
                  <span className="rounded-md px-1.5 py-0.5 font-semibold" style={getScorePillStyle(score)}>
                    {score}%
                  </span>
                )}
              </div>
              <p className="line-clamp-3 text-[13.5px] leading-snug">{unit.text}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
};

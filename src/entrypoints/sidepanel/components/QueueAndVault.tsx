import React, { useMemo, useState } from 'react';
import { ArrowRight, Play, Search, Trash2 } from 'lucide-react';
import type { SavedCard, ShadowUnit } from '../../../core/types';
import { WaveformBars } from './WaveformBars';
import { synthesizeDeterministicPeaks } from '../../../audio/waveform';

interface QueueViewProps {
  units: ShadowUnit[];
  currentIndex: number;
  scoresByIndex: Record<number, number>;
  onJumpTo: (index: number) => void;
}

export const QueueView: React.FC<QueueViewProps> = ({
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
        <p className="text-[14px] font-medium">No active sentence queue</p>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
          Load a YouTube video or extract an article from the Practice tab to browse every sentence
          here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b px-3.5 py-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <div
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${units.length} sentences…`}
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
                  {unit.audio.kind === 'youtube-segment' &&
                    ` · ${Math.floor(unit.audio.startMs / 60000)}:${String(
                      Math.floor((unit.audio.startMs % 60000) / 1000),
                    ).padStart(2, '0')}`}
                </span>
                {score !== undefined && (
                  <span
                    className="rounded-md px-1.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor:
                        score >= 80
                          ? 'var(--semantic-correct-soft)'
                          : score >= 55
                            ? 'var(--semantic-close-soft)'
                            : 'var(--semantic-missed-soft)',
                      color:
                        score >= 80
                          ? 'var(--semantic-correct)'
                          : score >= 55
                            ? 'var(--semantic-close)'
                            : 'var(--semantic-missed)',
                    }}
                  >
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

interface VaultViewProps {
  cards: SavedCard[];
  recordingBytes: number;
  onPlayCard: (card: SavedCard) => void;
  onPracticeCard: (card: SavedCard) => void;
  onDeleteCard: (id: string) => void;
  onDrillAll: (cards: SavedCard[]) => void;
}

export const VaultView: React.FC<VaultViewProps> = ({
  cards,
  recordingBytes,
  onPlayCard,
  onPracticeCard,
  onDeleteCard,
  onDrillAll,
}) => {
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<'ALL' | 'EN' | 'ZH' | 'JA'>('ALL');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((card) => {
      if (langFilter !== 'ALL') {
        const prefix = card.lang.slice(0, 2).toUpperCase();
        if (prefix !== langFilter) return false;
      }
      if (!q) return true;
      return (
        card.text.toLowerCase().includes(q) ||
        card.sourceTitle.toLowerCase().includes(q)
      );
    });
  }, [cards, query, langFilter]);

  const mb = (recordingBytes / (1024 * 1024)).toFixed(1);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search + Language Filter Pills */}
      <div
        className="flex shrink-0 items-center gap-2 border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter sentences…"
            className="w-full bg-transparent text-[12.5px] outline-none"
          />
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {(['ALL', 'EN', 'ZH', 'JA'] as const).map((code) => {
            const active = langFilter === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => setLangFilter(code)}
                className="tactile-btn font-mono-tabular h-7 rounded-lg border px-2 text-[11px] font-medium"
                style={{
                  backgroundColor: active ? 'var(--text-primary)' : 'var(--bg-surface)',
                  color: active ? 'var(--bg-canvas)' : 'var(--text-secondary)',
                  borderColor: active ? 'var(--text-primary)' : 'var(--border-subtle)',
                }}
              >
                {code === 'ALL' ? 'All' : code}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cards List */}
      <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
        {filtered.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-[13.5px] font-medium">No saved hard sentences yet</p>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Bookmark tricky sentences during practice to keep your recordings and drill them
              together.
            </p>
          </div>
        ) : (
          filtered.map((card) => {
            const score = card.latestScore;
            const thumbPeaks =
              card.recordingPeaks?.slice(0, 24) ??
              synthesizeDeterministicPeaks(card.text.length * 19, 24);

            return (
              <div
                key={card.id}
                className="space-y-2.5 rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11.5px]">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor:
                          card.sourceKind === 'youtube'
                            ? 'var(--accent-source)'
                            : 'var(--text-secondary)',
                      }}
                    />
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {card.sourceKind === 'youtube' ? 'YouTube' : 'Article · TTS'}
                    </span>
                    <span
                      className="font-mono-tabular rounded-md border px-1.5 py-0.5 text-[10.5px]"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {card.lang}
                    </span>
                  </div>

                  {score !== null && (
                    <span
                      className="font-mono-tabular rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor:
                          score >= 80
                            ? 'var(--semantic-correct-soft)'
                            : score >= 55
                              ? 'var(--semantic-close-soft)'
                              : 'var(--semantic-missed-soft)',
                        color:
                          score >= 80
                            ? 'var(--semantic-correct)'
                            : score >= 55
                              ? 'var(--semantic-close)'
                              : 'var(--semantic-missed)',
                      }}
                    >
                      {score}%
                    </span>
                  )}
                </div>

                <p className="text-[14.5px] leading-snug break-words">{card.text}</p>

                <div
                  className="flex items-center gap-2 rounded-lg px-2.5 py-1.5"
                  style={{ backgroundColor: 'var(--bg-canvas)' }}
                >
                  <div className="w-28 shrink-0">
                    <WaveformBars
                      peaks={thumbPeaks}
                      progress={card.recordingId ? 0.6 : 0}
                      accent="source"
                      height={18}
                      compact
                    />
                  </div>
                  <span className="ml-auto font-mono-tabular text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {card.recordingDurationMs
                      ? `${(card.recordingDurationMs / 1000).toFixed(1)}s`
                      : 'No rec'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span
                    className="truncate text-[11.5px]"
                    style={{ color: 'var(--text-secondary)' }}
                    title={card.sourceTitle}
                  >
                    {card.sourceTitle}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {card.recordingId && (
                      <button
                        type="button"
                        onClick={() => onPlayCard(card)}
                        aria-label="Play saved recording"
                        className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onPracticeCard(card)}
                      aria-label="Practice this sentence"
                      className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCard(card.id)}
                      aria-label="Delete saved sentence"
                      className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pinned Utility Footer */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-t px-3.5 py-2.5"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <span className="truncate font-mono-tabular text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {cards.length} saved · {mb} MB recordings
        </span>
        <button
          type="button"
          disabled={filtered.length === 0}
          onClick={() => onDrillAll(filtered)}
          className="tactile-btn shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-medium disabled:opacity-40"
          style={{
            backgroundColor: 'var(--text-primary)',
            color: 'var(--bg-canvas)',
          }}
        >
          Drill All Saved ({filtered.length})
        </button>
      </div>
    </div>
  );
};

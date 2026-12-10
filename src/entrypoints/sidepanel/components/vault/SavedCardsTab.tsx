import React from 'react';
import { ArrowRight, Play, Trash2 } from 'lucide-react';
import {
  getVideoPlatformLabel,
  isVideoSourceKind,
  type SavedCard,
  type UiLocale,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { WaveformBars } from '../WaveformBars';
import { synthesizeDeterministicPeaks } from '../../../../audio/waveform';
import { getScorePillStyle } from './QueueView';

interface SavedCardsTabProps {
  locale: UiLocale;
  totalCount: number;
  cards: SavedCard[];
  recordingBytes: number;
  onPlayCard: (card: SavedCard) => void;
  onPracticeCard: (card: SavedCard) => void;
  onDeleteCard: (id: string) => void;
  onDrillAll: (cards: SavedCard[]) => void;
}

function getSourceDotColor(sourceKind: SavedCard['sourceKind']): string {
  if (sourceKind === 'netflix') return '#E50914';
  if (sourceKind === 'youtube') return 'var(--accent-source)';
  return 'var(--text-secondary)';
}

const SavedSentenceCard: React.FC<{
  card: SavedCard;
  onPlay: (card: SavedCard) => void;
  onPractice: (card: SavedCard) => void;
  onDelete: (id: string) => void;
}> = ({ card, onPlay, onPractice, onDelete }) => {
  const thumbPeaks =
    card.recordingPeaks?.slice(0, 24) ?? synthesizeDeterministicPeaks(card.text.length * 19, 24);

  return (
    <div
      className="space-y-2.5 rounded-xl border p-3.5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11.5px]">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: getSourceDotColor(card.sourceKind) }} />
          <span style={{ color: 'var(--text-secondary)' }}>
            {isVideoSourceKind(card.sourceKind) ? getVideoPlatformLabel(card.sourceKind) : 'Article · TTS'}
          </span>
          <span
            className="font-mono-tabular rounded-md border px-1.5 py-0.5 text-[10.5px]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            {card.lang}
          </span>
        </div>

        {card.latestScore !== null && (
          <span
            className="font-mono-tabular rounded-md px-1.5 py-0.5 text-[11px] font-semibold"
            style={getScorePillStyle(card.latestScore)}
          >
            {card.latestScore}%
          </span>
        )}
      </div>

      <p className="break-words text-[14.5px] leading-snug">{card.text}</p>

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
          {card.recordingDurationMs ? `${(card.recordingDurationMs / 1000).toFixed(1)}s` : 'No rec'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="truncate text-[11.5px]" style={{ color: 'var(--text-secondary)' }} title={card.sourceTitle}>
          {card.sourceTitle}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {card.recordingId && (
            <button
              type="button"
              onClick={() => onPlay(card)}
              aria-label="Play saved recording"
              className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Play className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onPractice(card)}
            aria-label="Practice this sentence"
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
            style={{ color: 'var(--text-primary)' }}
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(card.id)}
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
};

export const SavedCardsTab: React.FC<SavedCardsTabProps> = ({
  locale,
  totalCount,
  cards,
  recordingBytes,
  onPlayCard,
  onPracticeCard,
  onDeleteCard,
  onDrillAll,
}) => {
  const mb = (recordingBytes / (1024 * 1024)).toFixed(1);
  return (
    <>
      <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
        {cards.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-[13.5px] font-medium">{t(locale, 'vaultEmptyTitle')}</p>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              {t(locale, 'vaultEmptyDesc')}
            </p>
          </div>
        ) : (
          cards.map((card) => (
            <SavedSentenceCard
              key={card.id}
              card={card}
              onPlay={onPlayCard}
              onPractice={onPracticeCard}
              onDelete={onDeleteCard}
            />
          ))
        )}
      </div>

      <div
        className="flex shrink-0 items-center justify-between gap-2 border-t px-3.5 py-2.5"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
      >
        <span className="truncate font-mono-tabular text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          {totalCount} {t(locale, 'savedCountUnit')} · {mb} MB {t(locale, 'recordingsUnit')}
        </span>
        <button
          type="button"
          disabled={cards.length === 0}
          onClick={() => onDrillAll(cards)}
          className="tactile-btn shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-medium disabled:opacity-40"
          style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
        >
          {t(locale, 'drillAllSaved')} ({cards.length})
        </button>
      </div>
    </>
  );
};

import React from 'react';
import { ArrowRight, Play, Translate, Trash } from '@phosphor-icons/react';
import {
  getVideoPlatformLabel,
  isVideoSourceKind,
  type SavedCard,
  type UiLocale,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { ShadoloMascot } from '../../../shared/ShadoloMascot';
import { WaveformBars } from '../WaveformBars';
import { synthesizeDeterministicPeaks } from '../../../../audio/waveform';
import { getScorePillStyle } from './QueueView';
import type { SentenceTranslationState } from '../../hooks/useTranslations';

interface SavedCardsTabProps {
  locale: UiLocale;
  totalCount: number;
  cards: SavedCard[];
  recordingBytes: number;
  getSentenceTranslation: (sentence: string, lang: string) => SentenceTranslationState;
  onToggleSentenceTranslation: (sentence: string, lang: string) => void;
  onRetrySentenceTranslation: (sentence: string, lang: string) => void;
  onPlayCard: (card: SavedCard) => void;
  onPracticeCard: (card: SavedCard) => void;
  onDeleteCard: (id: string) => void;
  onDrillAll: (cards: SavedCard[]) => void;
}

function getSourceDotColor(sourceKind: SavedCard['sourceKind']): string {
  if (sourceKind === 'netflix') return '#E50914';
  if (sourceKind === 'bilibili') return '#FB7299';
  if (sourceKind === 'youtube') return 'var(--accent-primary)';
  return 'var(--text-secondary)';
}

const SavedSentenceCard: React.FC<{
  locale: UiLocale;
  card: SavedCard;
  sentenceState: SentenceTranslationState;
  onToggleSentence: () => void;
  onRetrySentence: () => void;
  onPlay: (card: SavedCard) => void;
  onPractice: (card: SavedCard) => void;
  onDelete: (id: string) => void;
}> = ({
  locale,
  card,
  sentenceState,
  onToggleSentence,
  onRetrySentence,
  onPlay,
  onPractice,
  onDelete,
}) => {
  const thumbPeaks =
    card.recordingPeaks?.slice(0, 22) ?? synthesizeDeterministicPeaks(card.text.length * 19, 22);

  return (
    <div className="q-card space-y-2.5 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11.5px]">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: getSourceDotColor(card.sourceKind) }} />
          <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
            {isVideoSourceKind(card.sourceKind) ? getVideoPlatformLabel(card.sourceKind) : 'Article · TTS'}
          </span>
          <span
            className="font-mono-tabular rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            {card.lang}
          </span>
        </div>

        {card.latestScore !== null && (
          <span
            className="font-mono-tabular rounded-full px-2 py-0.5 text-[11px] font-bold"
            style={getScorePillStyle(card.latestScore)}
          >
            {card.latestScore}%
          </span>
        )}
      </div>

      <div className="space-y-1">
        <p className="break-words text-[14.5px] font-semibold leading-snug">{card.text}</p>
        {sentenceState.expanded && (
          <div className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {sentenceState.entry ? (
              <p className="break-words">{sentenceState.entry.translation}</p>
            ) : sentenceState.loading ? (
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t(locale, 'mistakeSentenceTranslating')}
              </span>
            ) : sentenceState.failed ? (
              <button
                type="button"
                onClick={onRetrySentence}
                className="text-left text-[11px] underline decoration-dotted underline-offset-2"
                style={{ color: 'var(--text-muted)' }}
              >
                {t(locale, 'mistakeSentenceTranslateFailed')}
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div
        className="flex items-center gap-2 rounded-xl px-2.5 py-2"
        style={{ backgroundColor: 'var(--bg-subtle)' }}
      >
        <div className="w-28 shrink-0">
          <WaveformBars
            peaks={thumbPeaks}
            progress={card.recordingId ? 0.65 : 0}
            accent="source"
            height={18}
            compact
          />
        </div>
        <span className="ml-auto font-mono-tabular text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
          {card.recordingDurationMs ? `${(card.recordingDurationMs / 1000).toFixed(1)}s` : 'No rec'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="truncate text-[11.5px]" style={{ color: 'var(--text-secondary)' }} title={card.sourceTitle}>
          {card.sourceTitle}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {!sentenceState.skipped && (
            <button
              type="button"
              onClick={onToggleSentence}
              aria-label={
                sentenceState.expanded
                  ? t(locale, 'mistakeHideSentenceTranslation')
                  : t(locale, 'mistakeTranslateSentence')
              }
              title={
                sentenceState.expanded
                  ? t(locale, 'mistakeHideSentenceTranslation')
                  : t(locale, 'mistakeTranslateSentence')
              }
              aria-pressed={sentenceState.expanded}
              className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
              style={
                sentenceState.expanded
                  ? { backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }
                  : { color: 'var(--text-secondary)' }
              }
            >
              <Translate className="h-3.5 w-3.5" weight={sentenceState.expanded ? 'fill' : 'duotone'} />
            </button>
          )}
          {card.recordingId && (
            <button
              type="button"
              data-sfx="play"
              onClick={() => onPlay(card)}
              aria-label="Play saved recording"
              className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
              style={{ color: 'var(--accent-primary-ink)' }}
            >
              <Play className="h-3.5 w-3.5" weight="fill" />
            </button>
          )}
          <button
            type="button"
            data-sfx="next"
            onClick={() => onPractice(card)}
            aria-label="Practice this sentence"
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
            style={{ color: 'var(--text-primary)' }}
          >
            <ArrowRight className="h-4 w-4" weight="bold" />
          </button>
          <button
            type="button"
            data-sfx="danger"
            onClick={() => onDelete(card.id)}
            aria-label="Delete saved sentence"
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
            style={{ color: 'var(--text-muted)' }}
          >
            <Trash className="h-3.5 w-3.5" weight="duotone" />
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
  getSentenceTranslation,
  onToggleSentenceTranslation,
  onRetrySentenceTranslation,
  onPlayCard,
  onPracticeCard,
  onDeleteCard,
  onDrillAll,
}) => {
  const mb = (recordingBytes / (1024 * 1024)).toFixed(1);
  return (
    <>
      <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2">
        {cards.length === 0 ? (
          <div className="flex flex-col items-center py-10 text-center">
            <ShadoloMascot mood="encourage" size="xl" animate="float" className="mb-3" />
            <p className="text-[14px] font-bold">{t(locale, 'vaultEmptyTitle')}</p>
            <p className="mt-1 max-w-[250px] text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t(locale, 'vaultEmptyDesc')}
            </p>
          </div>
        ) : (
          cards.map((card) => (
            <SavedSentenceCard
              key={card.id}
              locale={locale}
              card={card}
              sentenceState={getSentenceTranslation(card.text, card.lang)}
              onToggleSentence={() => onToggleSentenceTranslation(card.text, card.lang)}
              onRetrySentence={() => onRetrySentenceTranslation(card.text, card.lang)}
              onPlay={onPlayCard}
              onPractice={onPracticeCard}
              onDelete={onDeleteCard}
            />
          ))
        )}
      </div>

      <div className="shrink-0 px-3 pb-3 pt-1">
        <div className="q-dock flex items-center justify-between gap-2 px-3.5 py-2.5">
          <span className="truncate font-mono-tabular text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
            {totalCount} {t(locale, 'savedCountUnit')} · {mb} MB {t(locale, 'recordingsUnit')}
          </span>
          <button
            type="button"
            disabled={cards.length === 0}
            onClick={() => onDrillAll(cards)}
            className="q-button shrink-0 px-3.5 py-2 text-[12px] disabled:opacity-40"
          >
            {t(locale, 'drillAllSaved')} ({cards.length})
          </button>
        </div>
      </div>
    </>
  );
};

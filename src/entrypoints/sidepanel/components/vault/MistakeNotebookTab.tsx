import React from 'react';
import {
  ArrowCounterClockwise,
  ArrowRight,
  CheckCircle,
  CopySimple,
  Lightning,
  Prohibit,
  SpeakerHigh,
  Translate,
  Trash,
} from '@phosphor-icons/react';
import type { MistakeStatus, MistakeWordEntry, UiLocale } from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { ShadoloMascot } from '../../../shared/ShadoloMascot';
import { renderHighlightedFocusWord } from '../shared/HighlightFocusWord';
import type { SentenceTranslationState, WordTranslationState } from '../../hooks/useTranslations';

interface MistakeNotebookTabProps {
  locale: UiLocale;
  entries: MistakeWordEntry[];
  showTranslations: boolean;
  getWordTranslation: (word: string, lang: string) => WordTranslationState;
  onRetryWordTranslation: (word: string, lang: string) => void;
  getSentenceTranslation: (sentence: string, lang: string) => SentenceTranslationState;
  onToggleSentenceTranslation: (sentence: string, lang: string) => void;
  onRetrySentenceTranslation: (sentence: string, lang: string) => void;
  onSpeakWord: (word: string, lang: string) => void;
  onDrillMistakes: (entries: MistakeWordEntry[], mode: 'context' | 'word') => void;
  onSetMistakeStatus: (id: string, status: MistakeStatus) => void;
  onDeleteMistake: (id: string) => void;
  onExportMistakesTsv: (entries: MistakeWordEntry[]) => void;
}

function getMistakeBadgeStyle(entry: MistakeWordEntry, isRecurring: boolean) {
  if (entry.status === 'mastered') {
    return { backgroundColor: 'var(--semantic-correct-soft)', color: 'var(--semantic-correct)' };
  }
  if (isRecurring) {
    return { backgroundColor: 'var(--semantic-missed-soft)', color: 'var(--semantic-missed)' };
  }
  return { backgroundColor: 'var(--accent-highlight-soft)', color: 'var(--accent-highlight-ink)' };
}

const MistakeWordActionBar: React.FC<{
  locale: UiLocale;
  entry: MistakeWordEntry;
  canTranslateSentence: boolean;
  sentenceExpanded: boolean;
  onToggleSentenceTranslation: () => void;
  onSpeakWord: (word: string, lang: string) => void;
  onDrill: (entry: MistakeWordEntry) => void;
  onSetStatus: (id: string, status: MistakeStatus) => void;
  onDelete: (id: string) => void;
}> = ({
  locale,
  entry,
  canTranslateSentence,
  sentenceExpanded,
  onToggleSentenceTranslation,
  onSpeakWord,
  onDrill,
  onSetStatus,
  onDelete,
}) => (
  <div className="flex items-center justify-between gap-2 pt-0.5">
    <span className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }} title={entry.sourceTitle}>
      {entry.sourceTitle || (entry.source === 'manual' ? 'Manual' : 'Auto')}
    </span>
    <div className="flex shrink-0 items-center gap-1">
      {canTranslateSentence && (
        <button
          type="button"
          onClick={onToggleSentenceTranslation}
          aria-label={
            sentenceExpanded ? t(locale, 'mistakeHideSentenceTranslation') : t(locale, 'mistakeTranslateSentence')
          }
          title={
            sentenceExpanded ? t(locale, 'mistakeHideSentenceTranslation') : t(locale, 'mistakeTranslateSentence')
          }
          aria-pressed={sentenceExpanded}
          className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
          style={
            sentenceExpanded
              ? { backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }
              : { color: 'var(--text-secondary)' }
          }
        >
          <Translate className="h-3.5 w-3.5" weight={sentenceExpanded ? 'fill' : 'duotone'} />
        </button>
      )}
      <button
        type="button"
        data-sfx="play"
        onClick={() => onSpeakWord(entry.word, entry.lang)}
        aria-label={t(locale, 'mistakeSpeakWord')}
        title={t(locale, 'mistakeSpeakWord')}
        className="tactile-btn hover-surface inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold"
        style={{ backgroundColor: 'var(--accent-primary-soft)', color: 'var(--accent-primary-ink)' }}
      >
        <SpeakerHigh className="h-3.5 w-3.5" weight="duotone" />
      </button>
      <button
        type="button"
        data-sfx="next"
        onClick={() => onDrill(entry)}
        aria-label={t(locale, 'mistakeDrillContext')}
        title={t(locale, 'mistakeDrillContext')}
        className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
        style={{ color: 'var(--text-primary)' }}
      >
        <ArrowRight className="h-3.5 w-3.5" weight="bold" />
      </button>
      {entry.status === 'active' ? (
        <button
          type="button"
          data-sfx="star"
          onClick={() => onSetStatus(entry.id, 'mastered')}
          aria-label={t(locale, 'mistakeMarkMastered')}
          title={t(locale, 'mistakeMarkMastered')}
          className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
          style={{ color: 'var(--semantic-correct)' }}
        >
          <CheckCircle className="h-4 w-4" weight="duotone" />
        </button>
      ) : (
        <button
          type="button"
          data-sfx="cycle"
          onClick={() => onSetStatus(entry.id, 'active')}
          aria-label={t(locale, 'mistakeReactivate')}
          title={t(locale, 'mistakeReactivate')}
          className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
          style={{ color: 'var(--text-secondary)' }}
        >
          <ArrowCounterClockwise className="h-3.5 w-3.5" weight="duotone" />
        </button>
      )}
      <button
        type="button"
        data-sfx="danger"
        onClick={() => onSetStatus(entry.id, 'ignored')}
        aria-label={t(locale, 'mistakeIgnoreWord')}
        title={t(locale, 'mistakeIgnoreWord')}
        className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
        style={{ color: 'var(--text-muted)' }}
      >
        <Prohibit className="h-3.5 w-3.5" weight="duotone" />
      </button>
      <button
        type="button"
        data-sfx="danger"
        onClick={() => onDelete(entry.id)}
        aria-label="Delete mistake word"
        className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full"
        style={{ color: 'var(--text-muted)' }}
      >
        <Trash className="h-3.5 w-3.5" weight="duotone" />
      </button>
    </div>
  </div>
);

const MistakeWordMeaningRow: React.FC<{
  locale: UiLocale;
  state: WordTranslationState;
  onRetry: () => void;
}> = ({ locale, state, onRetry }) => {
  if (state.skipped) return null;
  if (state.entry) {
    const fullTooltip = state.entry.senses?.length
      ? state.entry.senses.join('\n')
      : state.entry.translation;
    return (
      <div
        className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12px] leading-snug"
        title={fullTooltip}
      >
        {state.entry.phonetic && (
          <span
            className="font-mono-tabular shrink-0 text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            {state.entry.phonetic}
          </span>
        )}
        <span className="min-w-0 break-words font-medium" style={{ color: 'var(--text-secondary)' }}>
          {state.entry.translation}
        </span>
      </div>
    );
  }
  if (state.loading) {
    return (
      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span
          className="inline-block h-1.5 w-1.5 animate-pulse rounded-full"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        />
        <span>{t(locale, 'mistakeTranslating')}</span>
      </div>
    );
  }
  if (state.failed) {
    return (
      <button
        type="button"
        onClick={onRetry}
        className="text-left text-[11px] underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-80"
        style={{ color: 'var(--text-muted)' }}
      >
        {t(locale, 'mistakeTranslateFailed')}
      </button>
    );
  }
  return null;
};

const MistakeWordCard: React.FC<{
  locale: UiLocale;
  entry: MistakeWordEntry;
  showTranslations: boolean;
  wordState: WordTranslationState;
  sentenceState: SentenceTranslationState;
  onRetryWord: () => void;
  onToggleSentence: () => void;
  onRetrySentence: () => void;
  onSpeakWord: (word: string, lang: string) => void;
  onDrill: (entry: MistakeWordEntry) => void;
  onSetStatus: (id: string, status: MistakeStatus) => void;
  onDelete: (id: string) => void;
}> = ({
  locale,
  entry,
  showTranslations,
  wordState,
  sentenceState,
  onRetryWord,
  onToggleSentence,
  onRetrySentence,
  onSpeakWord,
  onDrill,
  onSetStatus,
  onDelete,
}) => {
  const isRecurring = entry.missCount >= 2 && entry.status === 'active';
  const badgeText =
    entry.status === 'mastered' ? '✓' : locale === 'en' ? `${entry.missCount}×` : `错 ${entry.missCount} 次`;
  const canTranslateSentence = Boolean(entry.contextSentence && !sentenceState.skipped);

  return (
    <div
      className="q-card space-y-2 p-3.5"
      style={{
        borderColor: isRecurring ? 'var(--accent-highlight)' : 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[16px] font-bold tracking-tight">{entry.word}</span>
          <span
            className="font-mono-tabular shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold"
            style={getMistakeBadgeStyle(entry, isRecurring)}
          >
            {badgeText}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {entry.status === 'active' && (
            <span
              className="inline-flex items-center gap-1 text-[10.5px]"
              style={{ color: 'var(--text-secondary)' }}
              title="2 consecutive correct reads auto-graduate"
            >
              {[0, 1].map((step) => (
                <span
                  key={step}
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      entry.correctStreak > step ? 'var(--semantic-correct)' : 'var(--bg-subtle)',
                  }}
                />
              ))}
            </span>
          )}
          <span
            className="font-mono-tabular rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            {entry.lang}
          </span>
        </div>
      </div>

      {showTranslations && (
        <MistakeWordMeaningRow locale={locale} state={wordState} onRetry={onRetryWord} />
      )}

      {entry.lastSpoken && (
        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {locale === 'en' ? 'Often heard as: ' : '常读成：'}
          <span className="font-medium italic" style={{ color: 'var(--semantic-missed)' }}>
            {entry.lastSpoken}
          </span>
        </div>
      )}

      {entry.contextSentence && (
        <div
          className="space-y-1.5 rounded-xl px-3 py-2 text-[12.5px] leading-relaxed"
          style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
        >
          <p className="break-words">
            {renderHighlightedFocusWord(entry.contextSentence, entry.word)}
          </p>
          {sentenceState.expanded && (
            <div
              className="border-t pt-1.5 text-[12px] leading-relaxed"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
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
      )}

      <MistakeWordActionBar
        locale={locale}
        entry={entry}
        canTranslateSentence={canTranslateSentence}
        sentenceExpanded={sentenceState.expanded}
        onToggleSentenceTranslation={onToggleSentence}
        onSpeakWord={onSpeakWord}
        onDrill={onDrill}
        onSetStatus={onSetStatus}
        onDelete={onDelete}
      />
    </div>
  );
};

export const MistakeNotebookTab: React.FC<MistakeNotebookTabProps> = ({
  locale,
  entries,
  showTranslations,
  getWordTranslation,
  onRetryWordTranslation,
  getSentenceTranslation,
  onToggleSentenceTranslation,
  onRetrySentenceTranslation,
  onSpeakWord,
  onDrillMistakes,
  onSetMistakeStatus,
  onDeleteMistake,
  onExportMistakesTsv,
}) => (
  <>
    <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-2">
      {entries.length === 0 ? (
        <div className="flex flex-col items-center py-10 text-center">
          <ShadoloMascot mood="cheer" size="xl" animate="float" className="mb-3" />
          <p className="text-[14px] font-bold">{t(locale, 'mistakeEmptyTitle')}</p>
          <p className="mt-1 max-w-[250px] text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {t(locale, 'mistakeEmptyDesc')}
          </p>
        </div>
      ) : (
        entries.map((entry) => (
          <MistakeWordCard
            key={entry.id}
            locale={locale}
            entry={entry}
            showTranslations={showTranslations}
            wordState={getWordTranslation(entry.word, entry.lang)}
            sentenceState={getSentenceTranslation(entry.contextSentence, entry.lang)}
            onRetryWord={() => onRetryWordTranslation(entry.word, entry.lang)}
            onToggleSentence={() => onToggleSentenceTranslation(entry.contextSentence, entry.lang)}
            onRetrySentence={() => onRetrySentenceTranslation(entry.contextSentence, entry.lang)}
            onSpeakWord={onSpeakWord}
            onDrill={(e) => onDrillMistakes([e], 'context')}
            onSetStatus={onSetMistakeStatus}
            onDelete={onDeleteMistake}
          />
        ))
      )}
    </div>

    <div className="shrink-0 px-3 pb-3 pt-1">
      <div className="q-dock flex items-center justify-between gap-1.5 px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() => onExportMistakesTsv(entries)}
            title={t(locale, 'mistakeExportTsv')}
            className="q-button-soft inline-flex h-9 items-center gap-1 px-2.5 text-[11px] disabled:opacity-40"
          >
            <CopySimple className="h-3.5 w-3.5" weight="duotone" />
            <span>TSV</span>
          </button>
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() => onDrillMistakes(entries, 'word')}
            className="q-button-soft inline-flex h-9 items-center gap-1 px-2.5 text-[11.5px] disabled:opacity-40"
          >
            <Lightning className="h-3.5 w-3.5" weight="duotone" style={{ color: 'var(--accent-highlight-ink)' }} />
            <span>{t(locale, 'mistakeDrillWordsOnly')}</span>
          </button>
        </div>
        <button
          type="button"
          disabled={entries.length === 0}
          onClick={() => onDrillMistakes(entries, 'context')}
          className="q-button shrink-0 px-3.5 py-2 text-[12px] disabled:opacity-40"
        >
          {t(locale, 'mistakeDrillContext')} ({entries.length})
        </button>
      </div>
    </div>
  </>
);

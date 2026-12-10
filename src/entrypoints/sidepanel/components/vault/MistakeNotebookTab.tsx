import React from 'react';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Copy,
  RotateCcw,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import type { MistakeStatus, MistakeWordEntry, UiLocale } from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { renderHighlightedFocusWord } from '../shared/HighlightFocusWord';

interface MistakeNotebookTabProps {
  locale: UiLocale;
  entries: MistakeWordEntry[];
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
  return { backgroundColor: 'var(--semantic-close-soft)', color: 'var(--semantic-close)' };
}

const MistakeWordCard: React.FC<{
  locale: UiLocale;
  entry: MistakeWordEntry;
  onSpeakWord: (word: string, lang: string) => void;
  onDrill: (entry: MistakeWordEntry) => void;
  onSetStatus: (id: string, status: MistakeStatus) => void;
  onDelete: (id: string) => void;
}> = ({ locale, entry, onSpeakWord, onDrill, onSetStatus, onDelete }) => {
  const isRecurring = entry.missCount >= 2 && entry.status === 'active';
  const badgeText =
    entry.status === 'mastered' ? '✓' : locale === 'en' ? `${entry.missCount}×` : `错 ${entry.missCount} 次`;

  return (
    <div
      className="space-y-2 rounded-xl border p-3.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: isRecurring ? 'var(--semantic-close)' : 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[16px] font-semibold tracking-tight">{entry.word}</span>
          <span
            className="font-mono-tabular shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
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
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      entry.correctStreak > step ? 'var(--semantic-correct)' : 'var(--border-strong)',
                  }}
                />
              ))}
            </span>
          )}
          <span
            className="font-mono-tabular rounded border px-1.5 py-0.5 text-[10px]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            {entry.lang}
          </span>
        </div>
      </div>

      {entry.lastSpoken && (
        <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
          {locale === 'en' ? 'Often heard as: ' : '常读成: '}
          <span className="italic" style={{ color: 'var(--semantic-missed)' }}>
            {entry.lastSpoken}
          </span>
        </div>
      )}

      {entry.contextSentence && (
        <p
          className="break-words rounded-lg px-2.5 py-2 text-[12.5px] leading-relaxed"
          style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
        >
          {renderHighlightedFocusWord(entry.contextSentence, entry.word)}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }} title={entry.sourceTitle}>
          {entry.sourceTitle || (entry.source === 'manual' ? 'Manual' : 'Auto')}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onSpeakWord(entry.word, entry.lang)}
            aria-label={t(locale, 'mistakeSpeakWord')}
            title={t(locale, 'mistakeSpeakWord')}
            className="tactile-btn hover-surface inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent-source)' }}
          >
            <Volume2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDrill(entry)}
            aria-label={t(locale, 'mistakeDrillContext')}
            title={t(locale, 'mistakeDrillContext')}
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
            style={{ color: 'var(--text-primary)' }}
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          {entry.status === 'active' ? (
            <button
              type="button"
              onClick={() => onSetStatus(entry.id, 'mastered')}
              aria-label={t(locale, 'mistakeMarkMastered')}
              title={t(locale, 'mistakeMarkMastered')}
              className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
              style={{ color: 'var(--semantic-correct)' }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSetStatus(entry.id, 'active')}
              aria-label={t(locale, 'mistakeReactivate')}
              title={t(locale, 'mistakeReactivate')}
              className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
              style={{ color: 'var(--text-secondary)' }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onSetStatus(entry.id, 'ignored')}
            aria-label={t(locale, 'mistakeIgnoreWord')}
            title={t(locale, 'mistakeIgnoreWord')}
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
            style={{ color: 'var(--text-muted)' }}
          >
            <Ban className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(entry.id)}
            aria-label="Delete mistake word"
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

export const MistakeNotebookTab: React.FC<MistakeNotebookTabProps> = ({
  locale,
  entries,
  onSpeakWord,
  onDrillMistakes,
  onSetMistakeStatus,
  onDeleteMistake,
  onExportMistakesTsv,
}) => (
  <>
    <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
      {entries.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium">{t(locale, 'mistakeEmptyTitle')}</p>
          <p className="mt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            {t(locale, 'mistakeEmptyDesc')}
          </p>
        </div>
      ) : (
        entries.map((entry) => (
          <MistakeWordCard
            key={entry.id}
            locale={locale}
            entry={entry}
            onSpeakWord={onSpeakWord}
            onDrill={(e) => onDrillMistakes([e], 'context')}
            onSetStatus={onSetMistakeStatus}
            onDelete={onDeleteMistake}
          />
        ))
      )}
    </div>

    <div
      className="flex shrink-0 items-center justify-between gap-1.5 border-t px-3.5 py-2.5"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={entries.length === 0}
          onClick={() => onExportMistakesTsv(entries)}
          title={t(locale, 'mistakeExportTsv')}
          className="tactile-btn hover-surface inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium disabled:opacity-40"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <Copy className="h-3 w-3" />
          <span>TSV</span>
        </button>
        <button
          type="button"
          disabled={entries.length === 0}
          onClick={() => onDrillMistakes(entries, 'word')}
          className="tactile-btn hover-surface inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium disabled:opacity-40"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
        >
          <Zap className="h-3 w-3" />
          <span>{t(locale, 'mistakeDrillWordsOnly')}</span>
        </button>
      </div>
      <button
        type="button"
        disabled={entries.length === 0}
        onClick={() => onDrillMistakes(entries, 'context')}
        className="tactile-btn shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-medium disabled:opacity-40"
        style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
      >
        {t(locale, 'mistakeDrillContext')} ({entries.length})
      </button>
    </div>
  </>
);

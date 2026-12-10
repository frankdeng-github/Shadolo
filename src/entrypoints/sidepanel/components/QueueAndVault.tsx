import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Copy,
  Play,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  isVideoSegmentAudio,
  isVideoSourceKind,
  getVideoPlatformLabel,
  type MistakeStatus,
  type MistakeWordEntry,
  type SavedCard,
  type ShadowUnit,
  type UiLocale,
} from '../../../core/types';
import { t } from '../../../core/i18n';
import { normalizeMistakeWord, sortMistakeWordsForReview } from '../../../core/mistakes';
import { WaveformBars } from './WaveformBars';
import { synthesizeDeterministicPeaks } from '../../../audio/waveform';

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

function highlightWordInContext(sentence: string, word: string): React.ReactNode {
  const target = normalizeMistakeWord(word);
  if (!target || !sentence) return sentence;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = sentence.split(re);
  return parts.map((part, idx) =>
    normalizeMistakeWord(part) === target ? (
      <mark
        key={idx}
        className="rounded px-1 py-0.5 font-semibold"
        style={{
          backgroundColor: 'var(--semantic-close-soft)',
          color: 'var(--semantic-close)',
        }}
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

interface VaultViewProps {
  locale: UiLocale;
  initialSubTab?: 'words' | 'sentences';
  cards: SavedCard[];
  mistakes: MistakeWordEntry[];
  recordingBytes: number;
  onPlayCard: (card: SavedCard) => void;
  onPracticeCard: (card: SavedCard) => void;
  onDeleteCard: (id: string) => void;
  onDrillAll: (cards: SavedCard[]) => void;
  onSpeakWord: (word: string, lang: string) => void;
  onDrillMistakes: (entries: MistakeWordEntry[], mode: 'context' | 'word') => void;
  onSetMistakeStatus: (id: string, status: MistakeStatus) => void;
  onDeleteMistake: (id: string) => void;
  onExportMistakesTsv: (entries: MistakeWordEntry[]) => void;
}

export const VaultView: React.FC<VaultViewProps> = ({
  locale,
  initialSubTab = 'words',
  cards,
  mistakes,
  recordingBytes,
  onPlayCard,
  onPracticeCard,
  onDeleteCard,
  onDrillAll,
  onSpeakWord,
  onDrillMistakes,
  onSetMistakeStatus,
  onDeleteMistake,
  onExportMistakesTsv,
}) => {
  const [subTab, setSubTab] = useState<'words' | 'sentences'>(initialSubTab);
  const [mistakeFilter, setMistakeFilter] = useState<'due' | 'recurring' | 'mastered'>('due');
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<'ALL' | 'EN' | 'ZH' | 'JA'>('ALL');

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const activeMistakeCount = useMemo(
    () => mistakes.filter((m) => m.status === 'active').length,
    [mistakes],
  );

  const recurringMistakeCount = useMemo(
    () => mistakes.filter((m) => m.status === 'active' && m.missCount >= 2).length,
    [mistakes],
  );

  const masteredMistakeCount = useMemo(
    () => mistakes.filter((m) => m.status === 'mastered').length,
    [mistakes],
  );

  const filteredMistakes = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = mistakes.filter((m) => {
      if (mistakeFilter === 'due' && m.status !== 'active') return false;
      if (mistakeFilter === 'recurring' && (m.status !== 'active' || m.missCount < 2)) return false;
      if (mistakeFilter === 'mastered' && m.status !== 'mastered') return false;
      if (langFilter !== 'ALL') {
        const prefix = m.lang.slice(0, 2).toUpperCase();
        if (prefix !== langFilter) return false;
      }
      if (!q) return true;
      return (
        m.word.toLowerCase().includes(q) ||
        m.contextSentence.toLowerCase().includes(q) ||
        m.sourceTitle.toLowerCase().includes(q)
      );
    });
    return sortMistakeWordsForReview(matched);
  }, [mistakes, mistakeFilter, query, langFilter]);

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
      {/* Sub-navigation: Mistake Words vs Saved Sentences */}
      <div
        className="shrink-0 space-y-2 border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="grid grid-cols-2 rounded-lg border p-0.5 text-[12px] font-medium"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
          role="tablist"
          aria-label="Vault sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'words'}
            onClick={() => setSubTab('words')}
            className="flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5"
            style={{
              backgroundColor: subTab === 'words' ? 'var(--bg-surface)' : 'transparent',
              color: subTab === 'words' ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <span>{t(locale, 'vaultSubWords')}</span>
            <span
              className="font-mono-tabular rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor:
                  activeMistakeCount > 0 ? 'var(--semantic-missed-soft)' : 'var(--bg-subtle)',
                color:
                  activeMistakeCount > 0 ? 'var(--semantic-missed)' : 'var(--text-secondary)',
              }}
            >
              {activeMistakeCount}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'sentences'}
            onClick={() => setSubTab('sentences')}
            className="flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5"
            style={{
              backgroundColor: subTab === 'sentences' ? 'var(--bg-surface)' : 'transparent',
              color: subTab === 'sentences' ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <span>{t(locale, 'vaultSubSentences')}</span>
            <span
              className="font-mono-tabular rounded-full px-1.5 py-0.5 text-[10px]"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              {cards.length}
            </span>
          </button>
        </div>

        {/* Search + Language Filter Pills */}
        <div className="flex items-center gap-2">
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
              placeholder={
                subTab === 'words'
                  ? t(locale, 'mistakeSearchPlaceholder')
                  : t(locale, 'filterVaultPlaceholder')
              }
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

        {subTab === 'words' && (
          <div className="flex items-center gap-1.5 text-[11px]">
            {(
              [
                { id: 'due', label: t(locale, 'mistakeFilterDue'), count: activeMistakeCount },
                { id: 'recurring', label: t(locale, 'mistakeFilterRecurring'), count: recurringMistakeCount },
                { id: 'mastered', label: t(locale, 'mistakeFilterMastered'), count: masteredMistakeCount },
              ] as const
            ).map((pill) => {
              const active = mistakeFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setMistakeFilter(pill.id)}
                  className="tactile-btn inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium"
                  style={{
                    backgroundColor: active ? 'var(--accent-source-soft)' : 'var(--bg-surface)',
                    borderColor: active ? 'var(--accent-source)' : 'var(--border-subtle)',
                    color: active ? 'var(--accent-source)' : 'var(--text-secondary)',
                  }}
                >
                  <span>{pill.label}</span>
                  <span className="font-mono-tabular opacity-80">{pill.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {subTab === 'words' ? (
        <>
          {/* Mistake Words List */}
          <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
            {filteredMistakes.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-[13.5px] font-medium">{t(locale, 'mistakeEmptyTitle')}</p>
                <p className="mt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  {t(locale, 'mistakeEmptyDesc')}
                </p>
              </div>
            ) : (
              filteredMistakes.map((entry) => {
                const isRecurring = entry.missCount >= 2 && entry.status === 'active';
                return (
                  <div
                    key={entry.id}
                    className="space-y-2 rounded-xl border p-3.5"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: isRecurring ? 'var(--semantic-close)' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[16px] font-semibold tracking-tight">
                          {entry.word}
                        </span>
                        <span
                          className="font-mono-tabular shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                          style={{
                            backgroundColor:
                              entry.status === 'mastered'
                                ? 'var(--semantic-correct-soft)'
                                : isRecurring
                                  ? 'var(--semantic-missed-soft)'
                                  : 'var(--semantic-close-soft)',
                            color:
                              entry.status === 'mastered'
                                ? 'var(--semantic-correct)'
                                : isRecurring
                                  ? 'var(--semantic-missed)'
                                  : 'var(--semantic-close)',
                          }}
                        >
                          {entry.status === 'mastered'
                            ? '✓'
                            : locale === 'en'
                              ? `${entry.missCount}×`
                              : `错 ${entry.missCount} 次`}
                        </span>
                      </div>

                      {/* 2-step mastery streak indicator dots */}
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
                                    entry.correctStreak > step
                                      ? 'var(--semantic-correct)'
                                      : 'var(--border-strong)',
                                }}
                              />
                            ))}
                          </span>
                        )}
                        <span
                          className="font-mono-tabular rounded border px-1.5 py-0.5 text-[10px]"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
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
                        className="rounded-lg px-2.5 py-2 text-[12.5px] leading-relaxed break-words"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {highlightWordInContext(entry.contextSentence, entry.word)}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span
                        className="truncate text-[11px]"
                        style={{ color: 'var(--text-secondary)' }}
                        title={entry.sourceTitle}
                      >
                        {entry.sourceTitle || (entry.source === 'manual' ? 'Manual' : 'Auto')}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSpeakWord(entry.word, entry.lang)}
                          aria-label={t(locale, 'mistakeSpeakWord')}
                          title={t(locale, 'mistakeSpeakWord')}
                          className="tactile-btn hover-surface inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--accent-source)',
                          }}
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDrillMistakes([entry], 'context')}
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
                            onClick={() => onSetMistakeStatus(entry.id, 'mastered')}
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
                            onClick={() => onSetMistakeStatus(entry.id, 'active')}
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
                          onClick={() => onSetMistakeStatus(entry.id, 'ignored')}
                          aria-label={t(locale, 'mistakeIgnoreWord')}
                          title={t(locale, 'mistakeIgnoreWord')}
                          className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-md"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMistake(entry.id)}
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
              })
            )}
          </div>

          {/* Mistake Notebook Sticky Drill Footer */}
          <div
            className="flex shrink-0 items-center justify-between gap-1.5 border-t px-3.5 py-2.5"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={filteredMistakes.length === 0}
                onClick={() => onExportMistakesTsv(filteredMistakes)}
                title={t(locale, 'mistakeExportTsv')}
                className="tactile-btn hover-surface inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium disabled:opacity-40"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <Copy className="h-3 w-3" />
                <span>TSV</span>
              </button>
              <button
                type="button"
                disabled={filteredMistakes.length === 0}
                onClick={() => onDrillMistakes(filteredMistakes, 'word')}
                className="tactile-btn hover-surface inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium disabled:opacity-40"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
              >
                <Zap className="h-3 w-3" />
                <span>{t(locale, 'mistakeDrillWordsOnly')}</span>
              </button>
            </div>
            <button
              type="button"
              disabled={filteredMistakes.length === 0}
              onClick={() => onDrillMistakes(filteredMistakes, 'context')}
              className="tactile-btn shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-medium disabled:opacity-40"
              style={{
                backgroundColor: 'var(--text-primary)',
                color: 'var(--bg-canvas)',
              }}
            >
              {t(locale, 'mistakeDrillContext')} ({filteredMistakes.length})
            </button>
          </div>
        </>
      ) : (
        <>
          {/* Saved Sentences List */}
          <div className="studio-scroll flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
        {filtered.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-[13.5px] font-medium">{t(locale, 'vaultEmptyTitle')}</p>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              {t(locale, 'vaultEmptyDesc')}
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
                          card.sourceKind === 'netflix'
                            ? '#E50914'
                            : card.sourceKind === 'youtube'
                              ? 'var(--accent-source)'
                              : 'var(--text-secondary)',
                      }}
                    />
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {isVideoSourceKind(card.sourceKind)
                        ? getVideoPlatformLabel(card.sourceKind)
                        : 'Article · TTS'}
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
          {cards.length} {t(locale, 'savedCountUnit')} · {mb} MB {t(locale, 'recordingsUnit')}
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
          {t(locale, 'drillAllSaved')} ({filtered.length})
        </button>
      </div>
        </>
      )}
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { MagnifyingGlass, Translate } from '@phosphor-icons/react';
import type {
  MistakeStatus,
  MistakeWordEntry,
  SavedCard,
  UiLocale,
} from '../../../core/types';
import { t } from '../../../core/i18n';
import { sortMistakeWordsForReview } from '../../../core/mistakes';
import { QueueView } from './vault/QueueView';
import { MistakeNotebookTab } from './vault/MistakeNotebookTab';
import { SavedCardsTab } from './vault/SavedCardsTab';
import {
  loadShowMistakeTranslationsPref,
  saveShowMistakeTranslationsPref,
  useSentenceTranslations,
  useWordTranslations,
} from '../hooks/useTranslations';

export { QueueView };

type LangFilter = 'ALL' | 'EN' | 'ZH' | 'JA';
type MistakeFilter = 'due' | 'recurring' | 'mastered';

function matchesMistakeFilter(
  entry: MistakeWordEntry,
  filter: MistakeFilter,
  langFilter: LangFilter,
  query: string,
  translationText?: string,
): boolean {
  if (filter === 'due' && entry.status !== 'active') return false;
  if (filter === 'recurring' && (entry.status !== 'active' || entry.missCount < 2)) return false;
  if (filter === 'mastered' && entry.status !== 'mastered') return false;
  if (langFilter !== 'ALL' && entry.lang.slice(0, 2).toUpperCase() !== langFilter) return false;
  if (!query) return true;
  return (
    entry.word.toLowerCase().includes(query) ||
    entry.contextSentence.toLowerCase().includes(query) ||
    entry.sourceTitle.toLowerCase().includes(query) ||
    Boolean(translationText && translationText.toLowerCase().includes(query))
  );
}

const VaultSubTabButton: React.FC<{
  active: boolean;
  label: string;
  count: number;
  highlightBadge?: boolean;
  onClick: () => void;
}> = ({ active, label, count, highlightBadge = false, onClick }) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
    onClick={onClick}
    className="tactile-btn flex items-center justify-center gap-1.5 rounded-full px-2.5 py-1.5 font-semibold"
    style={{
      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
      boxShadow: active ? 'var(--shadow-card)' : 'none',
    }}
  >
    <span>{label}</span>
    <span
      className="font-mono-tabular rounded-full px-1.5 py-0.5 text-[10px] font-bold"
      style={{
        backgroundColor: highlightBadge ? 'var(--semantic-missed-soft)' : 'var(--bg-subtle)',
        color: highlightBadge ? 'var(--semantic-missed)' : 'var(--text-secondary)',
      }}
    >
      {count}
    </span>
  </button>
);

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

const VaultFilterHeader: React.FC<{
  locale: UiLocale;
  subTab: 'words' | 'sentences';
  activeMistakeCount: number;
  cardsCount: number;
  query: string;
  langFilter: LangFilter;
  mistakeFilter: MistakeFilter;
  showTranslations: boolean;
  filterPills: Array<{ id: MistakeFilter; label: string; count: number }>;
  onSelectSubTab: (tab: 'words' | 'sentences') => void;
  onChangeQuery: (q: string) => void;
  onSelectLangFilter: (lang: LangFilter) => void;
  onSelectMistakeFilter: (filter: MistakeFilter) => void;
  onToggleTranslations: () => void;
}> = ({
  locale,
  subTab,
  activeMistakeCount,
  cardsCount,
  query,
  langFilter,
  mistakeFilter,
  showTranslations,
  filterPills,
  onSelectSubTab,
  onChangeQuery,
  onSelectLangFilter,
  onSelectMistakeFilter,
  onToggleTranslations,
}) => (
  <div className="shrink-0 space-y-2.5 px-3.5 pb-2 pt-1">
    <div
      className="grid grid-cols-2 rounded-full border p-1 text-[12px]"
      style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
      role="tablist"
      aria-label="Vault sections"
    >
      <VaultSubTabButton
        active={subTab === 'words'}
        label={t(locale, 'vaultSubWords')}
        count={activeMistakeCount}
        highlightBadge={activeMistakeCount > 0}
        onClick={() => onSelectSubTab('words')}
      />
      <VaultSubTabButton
        active={subTab === 'sentences'}
        label={t(locale, 'vaultSubSentences')}
        count={cardsCount}
        onClick={() => onSelectSubTab('sentences')}
      />
    </div>

    <div className="flex items-center gap-2">
      <div
        className="flex min-w-0 flex-1 items-center gap-2 rounded-full border px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <MagnifyingGlass className="h-3.5 w-3.5 shrink-0" weight="duotone" style={{ color: 'var(--text-muted)' }} />
        <input
          type="text"
          value={query}
          onChange={(e) => onChangeQuery(e.target.value)}
          placeholder={
            subTab === 'words' ? t(locale, 'mistakeSearchPlaceholder') : t(locale, 'filterVaultPlaceholder')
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
              onClick={() => onSelectLangFilter(code)}
              data-active={active}
              className="q-pill font-mono-tabular h-7 px-2 text-[10.5px]"
            >
              {code === 'ALL' ? 'All' : code}
            </button>
          );
        })}
      </div>
    </div>

    {subTab === 'words' && (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {filterPills.map((pill) => {
          const active = mistakeFilter === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => onSelectMistakeFilter(pill.id)}
              data-active={active}
              className="q-pill inline-flex items-center gap-1 px-2.5 py-1"
            >
              <span>{pill.label}</span>
              <span className="font-mono-tabular opacity-80">{pill.count}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onToggleTranslations}
          data-active={showTranslations}
          aria-pressed={showTranslations}
          title={t(locale, 'mistakeTranslateToggle')}
          className="q-pill ml-auto inline-flex items-center gap-1 px-2.5 py-1"
        >
          <Translate className="h-3.5 w-3.5" weight={showTranslations ? 'fill' : 'duotone'} />
          <span>{t(locale, 'mistakeTranslateToggle')}</span>
        </button>
      </div>
    )}
  </div>
);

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
  const [mistakeFilter, setMistakeFilter] = useState<MistakeFilter>('due');
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<LangFilter>('ALL');
  const [showTranslations, setShowTranslations] = useState<boolean>(() =>
    loadShowMistakeTranslationsPref(),
  );

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const handleToggleTranslations = () => {
    setShowTranslations((prev) => {
      const next = !prev;
      saveShowMistakeTranslationsPref(next);
      return next;
    });
  };

  const activeMistakeCount = useMemo(() => mistakes.filter((m) => m.status === 'active').length, [mistakes]);
  const recurringMistakeCount = useMemo(
    () => mistakes.filter((m) => m.status === 'active' && m.missCount >= 2).length,
    [mistakes],
  );
  const masteredMistakeCount = useMemo(() => mistakes.filter((m) => m.status === 'mastered').length, [mistakes]);

  const baseVisibleMistakes = useMemo(
    () => sortMistakeWordsForReview(mistakes.filter((m) => matchesMistakeFilter(m, mistakeFilter, langFilter, ''))),
    [mistakes, mistakeFilter, langFilter],
  );

  const wordLookupTargets = useMemo(
    () => baseVisibleMistakes.map((m) => ({ word: m.word, lang: m.lang })),
    [baseVisibleMistakes],
  );

  const { getWordState, retryWord } = useWordTranslations(
    wordLookupTargets,
    subTab === 'words' && showTranslations,
  );
  const { getSentenceState, toggleSentence, retrySentence } = useSentenceTranslations();

  const filteredMistakes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return baseVisibleMistakes;
    return baseVisibleMistakes.filter((m) =>
      matchesMistakeFilter(m, mistakeFilter, langFilter, q, getWordState(m.word, m.lang).entry?.translation),
    );
  }, [baseVisibleMistakes, mistakeFilter, query, langFilter, getWordState]);

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((card) => {
      if (langFilter !== 'ALL' && card.lang.slice(0, 2).toUpperCase() !== langFilter) return false;
      if (!q) return true;
      return card.text.toLowerCase().includes(q) || card.sourceTitle.toLowerCase().includes(q);
    });
  }, [cards, query, langFilter]);

  const filterPills = [
    { id: 'due' as const, label: t(locale, 'mistakeFilterDue'), count: activeMistakeCount },
    { id: 'recurring' as const, label: t(locale, 'mistakeFilterRecurring'), count: recurringMistakeCount },
    { id: 'mastered' as const, label: t(locale, 'mistakeFilterMastered'), count: masteredMistakeCount },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <VaultFilterHeader
        locale={locale}
        subTab={subTab}
        activeMistakeCount={activeMistakeCount}
        cardsCount={cards.length}
        query={query}
        langFilter={langFilter}
        mistakeFilter={mistakeFilter}
        showTranslations={showTranslations}
        filterPills={filterPills}
        onSelectSubTab={setSubTab}
        onChangeQuery={setQuery}
        onSelectLangFilter={setLangFilter}
        onSelectMistakeFilter={setMistakeFilter}
        onToggleTranslations={handleToggleTranslations}
      />

      {subTab === 'words' ? (
        <MistakeNotebookTab
          locale={locale}
          entries={filteredMistakes}
          showTranslations={showTranslations}
          getWordTranslation={getWordState}
          onRetryWordTranslation={(word, lang) => void retryWord(word, lang)}
          getSentenceTranslation={getSentenceState}
          onToggleSentenceTranslation={toggleSentence}
          onRetrySentenceTranslation={retrySentence}
          onSpeakWord={onSpeakWord}
          onDrillMistakes={onDrillMistakes}
          onSetMistakeStatus={onSetMistakeStatus}
          onDeleteMistake={onDeleteMistake}
          onExportMistakesTsv={onExportMistakesTsv}
        />
      ) : (
        <SavedCardsTab
          locale={locale}
          totalCount={cards.length}
          cards={filteredCards}
          recordingBytes={recordingBytes}
          getSentenceTranslation={getSentenceState}
          onToggleSentenceTranslation={toggleSentence}
          onRetrySentenceTranslation={retrySentence}
          onPlayCard={onPlayCard}
          onPracticeCard={onPracticeCard}
          onDeleteCard={onDeleteCard}
          onDrillAll={onDrillAll}
        />
      )}
    </div>
  );
};

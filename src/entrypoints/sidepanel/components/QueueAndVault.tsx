import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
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

export { QueueView };

type LangFilter = 'ALL' | 'EN' | 'ZH' | 'JA';
type MistakeFilter = 'due' | 'recurring' | 'mastered';

function matchesMistakeFilter(
  entry: MistakeWordEntry,
  filter: MistakeFilter,
  langFilter: LangFilter,
  query: string,
): boolean {
  if (filter === 'due' && entry.status !== 'active') return false;
  if (filter === 'recurring' && (entry.status !== 'active' || entry.missCount < 2)) return false;
  if (filter === 'mastered' && entry.status !== 'mastered') return false;
  if (langFilter !== 'ALL' && entry.lang.slice(0, 2).toUpperCase() !== langFilter) return false;
  if (!query) return true;
  return (
    entry.word.toLowerCase().includes(query) ||
    entry.contextSentence.toLowerCase().includes(query) ||
    entry.sourceTitle.toLowerCase().includes(query)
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
    className="flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5"
    style={{
      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    }}
  >
    <span>{label}</span>
    <span
      className="font-mono-tabular rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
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

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const activeMistakeCount = useMemo(() => mistakes.filter((m) => m.status === 'active').length, [mistakes]);
  const recurringMistakeCount = useMemo(
    () => mistakes.filter((m) => m.status === 'active' && m.missCount >= 2).length,
    [mistakes],
  );
  const masteredMistakeCount = useMemo(() => mistakes.filter((m) => m.status === 'mastered').length, [mistakes]);

  const filteredMistakes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortMistakeWordsForReview(mistakes.filter((m) => matchesMistakeFilter(m, mistakeFilter, langFilter, q)));
  }, [mistakes, mistakeFilter, query, langFilter]);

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
      <div className="shrink-0 space-y-2 border-b px-3.5 py-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <div
          className="grid grid-cols-2 rounded-lg border p-0.5 text-[12px] font-medium"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
          role="tablist"
          aria-label="Vault sections"
        >
          <VaultSubTabButton
            active={subTab === 'words'}
            label={t(locale, 'vaultSubWords')}
            count={activeMistakeCount}
            highlightBadge={activeMistakeCount > 0}
            onClick={() => setSubTab('words')}
          />
          <VaultSubTabButton
            active={subTab === 'sentences'}
            label={t(locale, 'vaultSubSentences')}
            count={cards.length}
            onClick={() => setSubTab('sentences')}
          />
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border px-2.5 py-1.5"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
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
            {filterPills.map((pill) => {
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
        <MistakeNotebookTab
          locale={locale}
          entries={filteredMistakes}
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
          onPlayCard={onPlayCard}
          onPracticeCard={onPracticeCard}
          onDeleteCard={onDeleteCard}
          onDrillAll={onDrillAll}
        />
      )}
    </div>
  );
};

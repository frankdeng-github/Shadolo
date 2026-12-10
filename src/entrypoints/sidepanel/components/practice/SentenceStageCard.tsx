import React from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Ban, BookmarkPlus, Check, EyeOff, Volume2 } from 'lucide-react';
import type {
  MistakeWordEntry,
  ScoreResult,
  ShadowUnit,
  UiLocale,
} from '../../../../core/types';

type WordScoreItem = ScoreResult['words'][number];
import type { RewardTier } from '../../../../core/rewards';
import { t } from '../../../../core/i18n';
import { buildMistakeId } from '../../../../core/mistakes';
import { renderHighlightedFocusWord } from '../shared/HighlightFocusWord';

interface SentenceStageCardProps {
  locale: UiLocale;
  currentUnit: ShadowUnit;
  attemptToken: number;
  isComparing: boolean;
  blindMasked: boolean;
  latestScore: ScoreResult | null;
  scoreTier: RewardTier | null;
  showCardSheen: boolean;
  mistakeWordsMap: Map<string, MistakeWordEntry>;
  lastAutoCapturedWords: string[];
  onToggleBlind: () => void;
  onSpeakWord: (word: string, lang: string) => void;
  onToggleMistakeWord: (word: string, lang: string, matchedSpoken?: string) => void;
  onIgnoreMistakeWord: (word: string, lang: string) => void;
  onOpenMistakesTab: () => void;
}

function getWordTokenStyle(status: WordScoreItem['status'], isTracked: boolean): React.CSSProperties {
  const color =
    status === 'correct'
      ? 'var(--semantic-correct)'
      : status === 'close'
        ? 'var(--semantic-close)'
        : 'var(--semantic-missed)';
  return {
    color,
    textDecorationLine: status === 'missed' ? 'line-through' : status === 'close' ? 'underline' : 'none',
    textDecorationStyle: status === 'close' ? 'dotted' : 'solid',
    textUnderlineOffset: '3px',
    boxShadow: isTracked ? 'inset 0 -2px 0 var(--semantic-close)' : 'none',
  };
}

const ScoredWordToken: React.FC<{
  locale: UiLocale;
  item: WordScoreItem;
  lang: string;
  existing?: MistakeWordEntry;
  onSpeakWord: (word: string, lang: string) => void;
  onToggleMistakeWord: (word: string, lang: string, matchedSpoken?: string) => void;
  onIgnoreMistakeWord: (word: string, lang: string) => void;
}> = ({ locale, item, lang, existing, onSpeakWord, onToggleMistakeWord, onIgnoreMistakeWord }) => {
  const isTracked = existing?.status === 'active';
  const isIgnored = existing?.status === 'ignored';

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="inline cursor-pointer rounded px-0.5 align-baseline transition-colors hover:bg-[var(--bg-subtle)]"
          style={getWordTokenStyle(item.status, isTracked)}
        >
          {item.word}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          align="start"
          className="radix-pop-content z-50 w-52 space-y-1.5 rounded-xl border p-2.5 shadow-lg"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b pb-1.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="truncate text-[13.5px] font-semibold">{item.word}</span>
            {existing && existing.missCount > 0 && (
              <span
                className="font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{ backgroundColor: 'var(--semantic-missed-soft)', color: 'var(--semantic-missed)' }}
              >
                ×{existing.missCount}
              </span>
            )}
          </div>
          {item.matchedSpoken && item.status !== 'correct' && (
            <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {locale === 'en' ? 'Heard: ' : '读成: '}
              <span className="font-medium italic">{item.matchedSpoken}</span>
            </div>
          )}
          <div className="flex flex-col gap-1 pt-0.5">
            <button
              type="button"
              onClick={() => onSpeakWord(item.word, lang)}
              className="tactile-btn hover-surface flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-medium"
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-source)' }} />
              <span>{t(locale, 'mistakeSpeakWord')}</span>
            </button>
            <Popover.Close asChild>
              <button
                type="button"
                onClick={() => onToggleMistakeWord(item.word, lang, item.matchedSpoken)}
                className="tactile-btn hover-surface flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-medium"
              >
                {isTracked ? (
                  <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--semantic-correct)' }} />
                ) : (
                  <BookmarkPlus className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--semantic-close)' }} />
                )}
                <span>{isTracked ? t(locale, 'mistakePinRemove') : t(locale, 'mistakePinAdd')}</span>
              </button>
            </Popover.Close>
            {!isIgnored && (
              <Popover.Close asChild>
                <button
                  type="button"
                  onClick={() => onIgnoreMistakeWord(item.word, lang)}
                  className="tactile-btn hover-surface flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Ban className="h-3.5 w-3.5 shrink-0" />
                  <span>{t(locale, 'mistakeIgnoreWord')}</span>
                </button>
              </Popover.Close>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

export const SentenceStageCard: React.FC<SentenceStageCardProps> = ({
  locale,
  currentUnit,
  attemptToken,
  isComparing,
  blindMasked,
  latestScore,
  scoreTier,
  showCardSheen,
  mistakeWordsMap,
  lastAutoCapturedWords,
  onToggleBlind,
  onSpeakWord,
  onToggleMistakeWord,
  onIgnoreMistakeWord,
  onOpenMistakesTab,
}) => (
  <div
    className="relative overflow-hidden rounded-xl border p-4"
    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
  >
    {showCardSheen && (
      <div
        key={`sheen-${attemptToken}`}
        aria-hidden="true"
        className="reward-card-sheen pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{
          backgroundColor: scoreTier === 'perfect' ? 'var(--reward-gold)' : 'var(--semantic-correct)',
        }}
      />
    )}

    {isComparing && latestScore ? (
      <>
        <div className="mb-2.5 flex items-center justify-between gap-2 text-[11px]">
          <span
            className="font-mono-tabular font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            {t(locale, 'originalDiffTitle')}
          </span>
          <div className="flex shrink-0 items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--semantic-correct)' }} />
              {t(locale, 'legendMatch')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--semantic-close)' }} />
              {t(locale, 'legendClose')}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--semantic-missed)' }} />
              {t(locale, 'legendMissed')}
            </span>
          </div>
        </div>

        <p className="break-words text-[17px] font-medium leading-[1.65] tracking-[-0.01em]">
          {latestScore.words.map((item, idx) => (
            <React.Fragment key={`${item.word}-${idx}`}>
              {idx > 0 && ' '}
              <ScoredWordToken
                locale={locale}
                item={item}
                lang={currentUnit.lang}
                existing={mistakeWordsMap.get(buildMistakeId(item.word, currentUnit.lang))}
                onSpeakWord={onSpeakWord}
                onToggleMistakeWord={onToggleMistakeWord}
                onIgnoreMistakeWord={onIgnoreMistakeWord}
              />
            </React.Fragment>
          ))}
        </p>

        <div
          className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t pt-2 text-[11px]"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {lastAutoCapturedWords.length > 0 ? (
            <>
              <span className="min-w-0 truncate">
                {t(locale, 'mistakeAutoCapturedPrefix')} ({lastAutoCapturedWords.length}):{' '}
                <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {lastAutoCapturedWords.slice(0, 4).join(', ')}
                  {lastAutoCapturedWords.length > 4 ? '…' : ''}
                </strong>
              </span>
              <button
                type="button"
                onClick={onOpenMistakesTab}
                className="tactile-btn shrink-0 font-medium underline underline-offset-2"
                style={{ color: 'var(--accent-source)' }}
              >
                {t(locale, 'mistakeViewAll')}
              </button>
            </>
          ) : (
            <span>{t(locale, 'mistakeTapHint')}</span>
          )}
        </div>
      </>
    ) : (
      <div className="relative">
        {currentUnit.focusWord && (
          <div
            className="mb-2 flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px]"
            style={{ backgroundColor: 'var(--semantic-close-soft)', color: 'var(--semantic-close)' }}
          >
            <span className="truncate font-medium">
              {t(locale, 'mistakeFocusLabel')}: <strong className="font-semibold">{currentUnit.focusWord}</strong>
            </span>
            <button
              type="button"
              onClick={() => onSpeakWord(currentUnit.focusWord!, currentUnit.lang)}
              className="tactile-btn inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
            >
              <Volume2 className="h-3 w-3" />
              <span>{t(locale, 'mistakeSpeakWord')}</span>
            </button>
          </div>
        )}
        {blindMasked ? (
          <button type="button" onClick={onToggleBlind} className="w-full py-3 text-left">
            <p className="select-none text-[18px] font-medium leading-[1.55] tracking-[-0.01em] blur-[6px]" aria-hidden="true">
              {currentUnit.text}
            </p>
            <span className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              <EyeOff className="h-3.5 w-3.5" />
              {t(locale, 'blindActiveHint')}
            </span>
          </button>
        ) : (
          <p className="break-words text-[18px] font-medium leading-[1.55] tracking-[-0.01em]">
            {renderHighlightedFocusWord(currentUnit.text, currentUnit.focusWord)}
          </p>
        )}
      </div>
    )}
  </div>
);

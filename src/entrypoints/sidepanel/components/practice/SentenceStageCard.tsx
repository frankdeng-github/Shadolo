import React, { useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  BookmarkSimple,
  CheckCircle,
  EyeSlash,
  Prohibit,
  SpeakerHigh,
} from '@phosphor-icons/react';
import type {
  MistakeWordEntry,
  ScoreResult,
  ShadowUnit,
  UiLocale,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { buildMistakeId, normalizeMistakeWord } from '../../../../core/mistakes';
import { useSingleWordLookup } from '../../hooks/useTranslations';
import { tokenizeInteractiveSentence } from './wordTokenizer';

type WordScoreItem = ScoreResult['words'][number];

export interface SentenceInteractiveBodyProps {
  locale: UiLocale;
  currentUnit: ShadowUnit;
  isComparing: boolean;
  blindMasked: boolean;
  latestScore: ScoreResult | null;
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
    textUnderlineOffset: '4px',
    boxShadow: isTracked ? 'inset 0 -2px 0 var(--accent-highlight)' : 'none',
  };
}

const WordBubblePopover: React.FC<{
  locale: UiLocale;
  displayText: string;
  cleanWord: string;
  lang: string;
  status?: WordScoreItem['status'];
  matchedSpoken?: string;
  isFocusWord?: boolean;
  existing?: MistakeWordEntry;
  showIgnoreAction?: boolean;
  onSpeakWord: (word: string, lang: string) => void;
  onToggleMistakeWord: (word: string, lang: string, matchedSpoken?: string) => void;
  onIgnoreMistakeWord?: (word: string, lang: string) => void;
}> = ({
  locale,
  displayText,
  cleanWord,
  lang,
  status,
  matchedSpoken,
  isFocusWord = false,
  existing,
  showIgnoreAction = false,
  onSpeakWord,
  onToggleMistakeWord,
  onIgnoreMistakeWord,
}) => {
  const [open, setOpen] = useState(false);
  const lookup = useSingleWordLookup(cleanWord, lang, open);
  const isTracked = existing?.status === 'active';
  const isIgnored = existing?.status === 'ignored';

  const triggerStyle: React.CSSProperties = status
    ? getWordTokenStyle(status, isTracked)
    : isFocusWord
      ? {
          backgroundColor: 'var(--accent-highlight-soft)',
          color: 'var(--accent-highlight-ink)',
          borderRadius: '6px',
          padding: '0 4px',
        }
      : isTracked
        ? {
            boxShadow: 'inset 0 -2px 0 var(--accent-highlight)',
          }
        : {};

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="inline cursor-pointer rounded-md -mx-[2px] px-[2px] align-baseline transition-colors hover:bg-[var(--accent-primary-soft)]"
          style={triggerStyle}
        >
          {displayText}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={8}
          align="start"
          className="radix-pop-content z-50 w-56 space-y-1.5 rounded-2xl border p-2.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b pb-1.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="truncate text-[14px] font-bold tracking-tight">{cleanWord}</span>
            {existing && existing.missCount > 0 && (
              <span
                className="font-mono-tabular shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                style={{
                  backgroundColor: 'var(--semantic-missed-soft)',
                  color: 'var(--semantic-missed)',
                }}
              >
                ×{existing.missCount}
              </span>
            )}
          </div>

          {!lookup.skipped && (
            <div className="space-y-0.5 px-0.5 text-[11.5px] leading-snug">
              {lookup.entry ? (
                <>
                  {lookup.entry.phonetic && (
                    <div className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                      {lookup.entry.phonetic}
                    </div>
                  )}
                  <div className="break-words font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {lookup.entry.translation}
                  </div>
                </>
              ) : lookup.loading ? (
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {t(locale, 'mistakeTranslating')}
                </div>
              ) : lookup.failed ? (
                <button
                  type="button"
                  onClick={lookup.retry}
                  className="text-left text-[11px] underline decoration-dotted underline-offset-2"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t(locale, 'mistakeTranslateFailed')}
                </button>
              ) : null}
            </div>
          )}

          {matchedSpoken && status && status !== 'correct' && (
            <div
              className="rounded-xl px-2.5 py-1.5 text-[11.5px]"
              style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
            >
              {locale === 'en' ? 'Heard: ' : '读成：'}
              <span className="font-semibold italic" style={{ color: 'var(--text-primary)' }}>
                {matchedSpoken}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => onSpeakWord(cleanWord, lang)}
              className="tactile-btn hover-surface flex items-center gap-2 rounded-xl px-2 py-1.5 text-left text-[12px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              <SpeakerHigh
                className="h-4 w-4 shrink-0"
                weight="duotone"
                style={{ color: 'var(--accent-primary-ink)' }}
              />
              <span>{t(locale, 'mistakeSpeakWord')}</span>
            </button>

            <Popover.Close asChild>
              <button
                type="button"
                onClick={() => onToggleMistakeWord(cleanWord, lang, matchedSpoken)}
                className="tactile-btn hover-surface flex items-center gap-2 rounded-xl px-2 py-1.5 text-left text-[12px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {isTracked ? (
                  <CheckCircle
                    className="h-4 w-4 shrink-0"
                    weight="duotone"
                    style={{ color: 'var(--semantic-correct)' }}
                  />
                ) : (
                  <BookmarkSimple
                    className="h-4 w-4 shrink-0"
                    weight="duotone"
                    style={{ color: 'var(--accent-highlight-ink)' }}
                  />
                )}
                <span>{isTracked ? t(locale, 'mistakePinRemove') : t(locale, 'mistakePinAdd')}</span>
              </button>
            </Popover.Close>

            {showIgnoreAction && onIgnoreMistakeWord && !isIgnored && (
              <Popover.Close asChild>
                <button
                  type="button"
                  onClick={() => onIgnoreMistakeWord(cleanWord, lang)}
                  className="tactile-btn hover-surface flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[11.5px] font-medium"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Prohibit className="h-3.5 w-3.5 shrink-0" weight="duotone" />
                  <span>{t(locale, 'mistakeIgnoreWord')}</span>
                </button>
              </Popover.Close>
            )}
          </div>
          <Popover.Arrow className="fill-[var(--bg-surface)]" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

const ScoredSentenceBody: React.FC<{
  locale: UiLocale;
  currentUnit: ShadowUnit;
  latestScore: ScoreResult;
  mistakeWordsMap: Map<string, MistakeWordEntry>;
  lastAutoCapturedWords: string[];
  onSpeakWord: (word: string, lang: string) => void;
  onToggleMistakeWord: (word: string, lang: string, spoken?: string) => void;
  onIgnoreMistakeWord: (word: string, lang: string) => void;
  onOpenMistakesTab: () => void;
}> = ({
  locale,
  currentUnit,
  latestScore,
  mistakeWordsMap,
  lastAutoCapturedWords,
  onSpeakWord,
  onToggleMistakeWord,
  onIgnoreMistakeWord,
  onOpenMistakesTab,
}) => (
  <div className="space-y-2.5">
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
        {t(locale, 'originalDiffTitle')}
      </span>
      <div className="flex shrink-0 items-center gap-2.5" style={{ color: 'var(--text-secondary)' }}>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--semantic-correct)' }} />
          {t(locale, 'legendMatch')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--semantic-close)' }} />
          {t(locale, 'legendClose')}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--semantic-missed)' }} />
          {t(locale, 'legendMissed')}
        </span>
      </div>
    </div>

    <p className="break-words text-[17.5px] font-semibold leading-[1.68] tracking-[-0.01em]">
      {latestScore.words.map((item, idx) => (
        <React.Fragment key={`${item.word}-${idx}`}>
          {idx > 0 && ' '}
          <WordBubblePopover
            locale={locale}
            displayText={item.word}
            cleanWord={item.word}
            lang={currentUnit.lang}
            status={item.status}
            matchedSpoken={item.matchedSpoken}
            existing={mistakeWordsMap.get(buildMistakeId(item.word, currentUnit.lang))}
            showIgnoreAction
            onSpeakWord={onSpeakWord}
            onToggleMistakeWord={onToggleMistakeWord}
            onIgnoreMistakeWord={onIgnoreMistakeWord}
          />
        </React.Fragment>
      ))}
    </p>

    <div
      className="flex flex-wrap items-center justify-between gap-1.5 border-t pt-2 text-[11px]"
      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
    >
      {lastAutoCapturedWords.length > 0 ? (
        <>
          <span className="min-w-0 truncate">
            {t(locale, 'mistakeAutoCapturedPrefix')} ({lastAutoCapturedWords.length}):{' '}
            <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {lastAutoCapturedWords.slice(0, 4).join(', ')}
              {lastAutoCapturedWords.length > 4 ? '…' : ''}
            </strong>
          </span>
          <button
            type="button"
            onClick={onOpenMistakesTab}
            className="tactile-btn shrink-0 font-semibold underline underline-offset-2"
            style={{ color: 'var(--accent-primary-ink)' }}
          >
            {t(locale, 'mistakeViewAll')}
          </button>
        </>
      ) : (
        <span>{t(locale, 'mistakeTapHint')}</span>
      )}
    </div>
  </div>
);

const PracticeSentenceBody: React.FC<{
  locale: UiLocale;
  currentUnit: ShadowUnit;
  blindMasked: boolean;
  mistakeWordsMap: Map<string, MistakeWordEntry>;
  onToggleBlind: () => void;
  onSpeakWord: (word: string, lang: string) => void;
  onToggleMistakeWord: (word: string, lang: string, spoken?: string) => void;
}> = ({
  locale,
  currentUnit,
  blindMasked,
  mistakeWordsMap,
  onToggleBlind,
  onSpeakWord,
  onToggleMistakeWord,
}) => {
  const tokens = useMemo(
    () => tokenizeInteractiveSentence(currentUnit.text, currentUnit.lang),
    [currentUnit.text, currentUnit.lang],
  );
  const normalizedFocus = currentUnit.focusWord ? normalizeMistakeWord(currentUnit.focusWord) : '';

  return (
    <div className="relative space-y-2">
      {currentUnit.focusWord && (
        <div
          className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11.5px]"
          style={{
            backgroundColor: 'var(--accent-highlight-soft)',
            color: 'var(--accent-highlight-ink)',
          }}
        >
          <span className="truncate font-semibold">
            {t(locale, 'mistakeFocusLabel')}: <strong>{currentUnit.focusWord}</strong>
          </span>
          <button
            type="button"
            onClick={() => onSpeakWord(currentUnit.focusWord!, currentUnit.lang)}
            className="tactile-btn inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
          >
            <SpeakerHigh className="h-3.5 w-3.5" weight="duotone" />
            <span>{t(locale, 'mistakeSpeakWord')}</span>
          </button>
        </div>
      )}

      {blindMasked ? (
        <button type="button" onClick={onToggleBlind} className="w-full py-2 text-left">
          <p
            className="select-none text-[18.5px] font-semibold leading-[1.6] tracking-[-0.01em] blur-[7px]"
            aria-hidden="true"
          >
            {currentUnit.text}
          </p>
          <span
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-semibold"
            style={{
              backgroundColor: 'var(--accent-primary-soft)',
              color: 'var(--accent-primary-ink)',
            }}
          >
            <EyeSlash className="h-3.5 w-3.5" weight="duotone" />
            {t(locale, 'blindActiveHint')}
          </span>
        </button>
      ) : (
        <p className="break-words text-[18.5px] font-semibold leading-[1.62] tracking-[-0.012em]">
          {tokens.map((tok, idx) => {
            if (!tok.isWord) {
              return <React.Fragment key={idx}>{tok.raw}</React.Fragment>;
            }
            const isFocus = Boolean(
              normalizedFocus && normalizeMistakeWord(tok.cleanWord) === normalizedFocus,
            );
            const existing = mistakeWordsMap.get(buildMistakeId(tok.cleanWord, currentUnit.lang));
            return (
              <WordBubblePopover
                key={`${tok.cleanWord}-${idx}`}
                locale={locale}
                displayText={tok.raw}
                cleanWord={tok.cleanWord}
                lang={currentUnit.lang}
                isFocusWord={isFocus}
                existing={existing}
                onSpeakWord={onSpeakWord}
                onToggleMistakeWord={onToggleMistakeWord}
              />
            );
          })}
        </p>
      )}
    </div>
  );
};

export const SentenceInteractiveBody: React.FC<SentenceInteractiveBodyProps> = ({
  locale,
  currentUnit,
  isComparing,
  blindMasked,
  latestScore,
  mistakeWordsMap,
  lastAutoCapturedWords,
  onToggleBlind,
  onSpeakWord,
  onToggleMistakeWord,
  onIgnoreMistakeWord,
  onOpenMistakesTab,
}) =>
  isComparing && latestScore ? (
    <ScoredSentenceBody
      locale={locale}
      currentUnit={currentUnit}
      latestScore={latestScore}
      mistakeWordsMap={mistakeWordsMap}
      lastAutoCapturedWords={lastAutoCapturedWords}
      onSpeakWord={onSpeakWord}
      onToggleMistakeWord={onToggleMistakeWord}
      onIgnoreMistakeWord={onIgnoreMistakeWord}
      onOpenMistakesTab={onOpenMistakesTab}
    />
  ) : (
    <PracticeSentenceBody
      locale={locale}
      currentUnit={currentUnit}
      blindMasked={blindMasked}
      mistakeWordsMap={mistakeWordsMap}
      onToggleBlind={onToggleBlind}
      onSpeakWord={onSpeakWord}
      onToggleMistakeWord={onToggleMistakeWord}
    />
  );

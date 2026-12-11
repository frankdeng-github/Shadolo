import React, { useEffect, useRef } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Star } from '@phosphor-icons/react';
import {
  isVideoSegmentAudio,
  type AsrPrivacyMode,
  type MistakeWordEntry,
  type ScoreResult,
  type ShadowMode,
  type ShadowUnit,
  type UiLocale,
  type UserSettings,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { getRewardTier, type RewardTier } from '../../../../core/rewards';
import { ScoreRewardBanner } from '../ScoreRewardBanner';
import { SentenceInteractiveBody } from './SentenceStageCard';
import { WaveformAndTranscriptDeck } from './WaveformAndTranscriptDeck';
import { formatMs, getTierPillStyle } from './practiceHelpers';

export interface LyricFocusStreamProps {
  locale: UiLocale;
  settings: UserSettings;
  sessionId: string | null;
  units: ShadowUnit[];
  currentIndex: number;
  scoresByIndex: Record<number, number>;
  comboStreak: number;
  attemptToken: number;
  mode: ShadowMode;
  blindMasked: boolean;
  isBookmarked: boolean;
  isComparing: boolean;
  isRecording: boolean;
  isSynthesizing: boolean;
  isPlaying: boolean;
  playbackRate: number;
  sourcePeaks: number[];
  sourceDurationMs: number;
  sourceProgress: number;
  userProgress: number;
  isComparingPlayback: 'idle' | 'original' | 'user';
  micLevel: number;
  recordingElapsedMs: number;
  userRecordingPeaks: number[] | null;
  userRecordingDurationMs: number;
  asrMode: AsrPrivacyMode;
  liveTranscript: string;
  latestScore: ScoreResult | null;
  scoreTier: RewardTier | null;
  showCardSheen: boolean;
  mistakeWordsMap: Map<string, MistakeWordEntry>;
  lastAutoCapturedWords: string[];
  onJumpToUnit: (index: number) => void;
  onToggleBlind: () => void;
  onToggleBookmark: () => void;
  onToggleRewardSound: () => void;
  onSpeakWord: (word: string, lang: string) => void;
  onToggleMistakeWord: (word: string, lang: string, matchedSpoken?: string) => void;
  onIgnoreMistakeWord: (word: string, lang: string) => void;
  onOpenMistakesTab: () => void;
  onToggleRecord: () => void;
  onPlayOriginalOnly: () => void;
  onPlayUserOnly: () => void;
  onPlayCompareAB: () => void;
}

const DimLyricCard: React.FC<{
  locale: UiLocale;
  unit: ShadowUnit;
  idx: number;
  isNextUp: boolean;
  unitScore: number | undefined;
  onJumpToUnit: (index: number) => void;
}> = ({ locale, unit, idx, isNextUp, unitScore, onJumpToUnit }) => {
  const hasScore = typeof unitScore === 'number';
  const pillStyle = hasScore ? getTierPillStyle(getRewardTier(unitScore)) : null;

  return (
    <button
      type="button"
      data-sfx="tab"
      onClick={() => onJumpToUnit(idx)}
      className="q-card lyric-dim-card flex w-full flex-col gap-1.5 px-3.5 py-3 text-left"
    >
      <div className="flex w-full items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-bold"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            {String(idx + 1).padStart(2, '0')}
          </span>
          {isNextUp && !hasScore && (
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-primary-soft)',
                color: 'var(--accent-primary-ink)',
              }}
            >
              {t(locale, 'sessionNextUpLabel')}
            </span>
          )}
        </div>

        {hasScore && pillStyle ? (
          <span
            className="font-mono-tabular rounded-full px-2 py-0.5 text-[10.5px] font-bold"
            style={pillStyle}
          >
            {unitScore}%
          </span>
        ) : isVideoSegmentAudio(unit.audio) ? (
          <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {formatMs(unit.audio.startMs)}
          </span>
        ) : null}
      </div>

      <p
        className="line-clamp-3 break-words text-[14px] font-medium leading-[1.55]"
        style={{ color: 'var(--text-primary)' }}
      >
        {unit.text}
      </p>
    </button>
  );
};

const ActiveFocusCard: React.FC<{
  props: LyricFocusStreamProps;
  unit: ShadowUnit;
  activeCardRef: React.RefObject<HTMLDivElement | null>;
}> = ({ props, unit, activeCardRef }) => {
  const {
    locale,
    settings,
    currentIndex,
    isBookmarked,
    isComparing,
    isRecording,
    isPlaying,
    scoreTier,
    showCardSheen,
    attemptToken,
  } = props;

  const statusText = isRecording
    ? t(locale, 'statusRecording')
    : isComparing
      ? t(locale, 'sessionCurrentTag')
      : isPlaying
        ? t(locale, 'statusListening')
        : t(locale, 'sessionCurrentTag');

  return (
    <div
      ref={activeCardRef}
      className="q-card-focus relative overflow-hidden p-4 transition-transform duration-200"
      style={{
        borderColor: isRecording ? 'var(--accent-record)' : 'var(--accent-primary)',
      }}
    >
      {showCardSheen && (
        <div
          key={`sheen-${attemptToken}`}
          aria-hidden="true"
          className="reward-card-sheen pointer-events-none absolute inset-x-0 top-0 h-[3px]"
          style={{
            backgroundColor:
              scoreTier === 'perfect' ? 'var(--accent-highlight)' : 'var(--semantic-correct)',
          }}
        />
      )}

      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className="font-mono-tabular inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
            style={{
              backgroundColor: isRecording ? 'var(--accent-record)' : 'var(--accent-primary)',
            }}
          >
            #{String(currentIndex + 1).padStart(2, '0')} · {statusText}
          </span>
          {isVideoSegmentAudio(unit.audio) && (
            <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {formatMs(unit.audio.startMs)}
            </span>
          )}
        </div>

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              data-sfx={isBookmarked ? 'toggle-off' : 'star'}
              onClick={props.onToggleBookmark}
              aria-label={isBookmarked ? t(locale, 'savedInVault') : t(locale, 'saveToVault')}
              aria-pressed={isBookmarked}
              className="tactile-btn inline-flex h-8 w-8 items-center justify-center rounded-full border"
              style={{
                backgroundColor: isBookmarked ? 'var(--accent-highlight-soft)' : 'var(--bg-subtle)',
                borderColor: isBookmarked ? 'var(--accent-highlight)' : 'transparent',
                color: isBookmarked ? 'var(--accent-highlight)' : 'var(--text-secondary)',
              }}
            >
              <Star className="h-4 w-4" weight={isBookmarked ? 'fill' : 'duotone'} />
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="radix-pop-content z-50 rounded-xl px-2.5 py-1 text-[11px]"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
            >
              {isBookmarked ? t(locale, 'savedInVault') : t(locale, 'saveToVault')}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </div>

      <div className="space-y-3">
        {isComparing && (
          <ScoreRewardBanner
            locale={locale}
            latestScore={props.latestScore}
            attemptToken={attemptToken}
            comboStreak={props.comboStreak}
            playbackRate={props.playbackRate}
            rewardFeedbackMode={settings.rewardFeedbackMode}
            onToggleRewardSound={props.onToggleRewardSound}
          />
        )}

        <SentenceInteractiveBody
          locale={locale}
          currentUnit={unit}
          isComparing={isComparing}
          blindMasked={props.blindMasked}
          latestScore={props.latestScore}
          mistakeWordsMap={props.mistakeWordsMap}
          lastAutoCapturedWords={props.lastAutoCapturedWords}
          onToggleBlind={props.onToggleBlind}
          onSpeakWord={props.onSpeakWord}
          onToggleMistakeWord={props.onToggleMistakeWord}
          onIgnoreMistakeWord={props.onIgnoreMistakeWord}
          onOpenMistakesTab={props.onOpenMistakesTab}
        />

        <WaveformAndTranscriptDeck
          locale={locale}
          currentUnit={unit}
          mode={props.mode}
          isComparing={isComparing}
          isRecording={isRecording}
          isSynthesizing={props.isSynthesizing}
          isPlaying={isPlaying}
          sourcePeaks={props.sourcePeaks}
          sourceDurationMs={props.sourceDurationMs}
          sourceProgress={props.sourceProgress}
          userProgress={props.userProgress}
          isComparingPlayback={props.isComparingPlayback}
          micLevel={props.micLevel}
          recordingElapsedMs={props.recordingElapsedMs}
          userRecordingPeaks={props.userRecordingPeaks}
          userRecordingDurationMs={props.userRecordingDurationMs}
          asrMode={props.asrMode}
          liveTranscript={props.liveTranscript}
          latestScore={props.latestScore}
          onToggleRecord={props.onToggleRecord}
          onPlayOriginalOnly={props.onPlayOriginalOnly}
          onPlayUserOnly={props.onPlayUserOnly}
          onPlayCompareAB={props.onPlayCompareAB}
        />
      </div>
    </div>
  );
};

/**
 * Unified Apple Music-style lyric card stream:
 * Preceding & upcoming sentences stay quiet at opacity 0.55 while the active
 * focal card stays crisp, elevated, and houses inline audio/diff feedback.
 */
export const LyricFocusStream: React.FC<LyricFocusStreamProps> = (props) => {
  const { locale, sessionId, units, currentIndex, scoresByIndex, onJumpToUnit } = props;
  const activeCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = activeCardRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [currentIndex, sessionId]);

  return (
    <div className="space-y-3 pb-4 pt-1">
      {units.map((unit, idx) =>
        idx === currentIndex ? (
          <ActiveFocusCard key={unit.id} props={props} unit={unit} activeCardRef={activeCardRef} />
        ) : (
          <DimLyricCard
            key={unit.id}
            locale={locale}
            unit={unit}
            idx={idx}
            isNextUp={idx === currentIndex + 1}
            unitScore={scoresByIndex[idx]}
            onJumpToUnit={onJumpToUnit}
          />
        ),
      )}
    </div>
  );
};

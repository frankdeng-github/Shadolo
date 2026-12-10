import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  isVideoSegmentAudio,
  type AsrPrivacyMode,
  type CaptionTrackInfo,
  type MistakeWordEntry,
  type SessionProgressRecord,
  type ShadowMode,
  type ShadowUnit,
  type UiLocale,
  type UserSettings,
} from '../../../core/types';
import { t } from '../../../core/i18n';
import { getAutoAdvanceDelayMs, type SessionState } from '../../../core/session-machine';
import { getRewardTier } from '../../../core/rewards';
import { synthesizeDeterministicPeaks } from '../../../audio/waveform';
import { ScoreRewardBanner } from './ScoreRewardBanner';
import { EmptyLandingView } from './practice/EmptyLandingView';
import { PracticeMetaStrip } from './practice/PracticeMetaStrip';
import { SentenceStageCard } from './practice/SentenceStageCard';
import { WaveformAndTranscriptDeck } from './practice/WaveformAndTranscriptDeck';
import { SessionScriptDeck } from './practice/SessionScriptDeck';
import { PracticeTransportDock } from './practice/PracticeTransportDock';

interface PracticeStageProps {
  locale: UiLocale;
  settings: UserSettings;
  state: SessionState;
  currentUnit: ShadowUnit | undefined;
  tracks: CaptionTrackInfo[];
  activeTrackCode: string;
  playbackRate: number;
  sourceProgress: number;
  userProgress: number;
  isComparingPlayback: 'idle' | 'original' | 'user';
  micLevel: number;
  recordingElapsedMs: number;
  userRecordingPeaks: number[] | null;
  userRecordingDurationMs: number;
  asrMode: AsrPrivacyMode;
  isBookmarked: boolean;
  mistakeWordsMap: Map<string, MistakeWordEntry>;
  lastAutoCapturedWords: string[];
  recentSessions?: SessionProgressRecord[];
  resumingSessionId?: string | null;
  onResumeSession?: (session: SessionProgressRecord) => void;
  onDeleteRecentSession?: (sessionId: string) => void;
  onCaptureActiveTab: () => void;
  onStartQuickText: (text: string) => void;
  onSelectTrack: (langCode: string) => void;
  onSelectVoicePreset: (model: string, voice: string) => void;
  onToggleBlind: () => void;
  onToggleBookmark: () => void;
  onSpeakWord: (word: string, lang: string) => void;
  onToggleMistakeWord: (word: string, lang: string, matchedSpoken?: string) => void;
  onIgnoreMistakeWord: (word: string, lang: string) => void;
  onOpenMistakesTab: () => void;
  onReplay: () => void;
  onToggleRecord: () => void;
  onPlayOriginalOnly: () => void;
  onPlayUserOnly: () => void;
  onPlayCompareAB: () => void;
  onNext: () => void;
  onJumpToUnit: (index: number) => void;
  onSetMode: (mode: ShadowMode) => void;
  onCycleRate: () => void;
  onCycleLoop: () => void;
  onToggleAutoAdvance: (enabled: boolean) => void;
  onToggleRewardSound: () => void;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
}

function getSourceDurationMs(unit: ShadowUnit): number {
  if (isVideoSegmentAudio(unit.audio)) {
    return Math.max(500, unit.audio.endMs - unit.audio.startMs);
  }
  if (unit.audio.kind === 'tts-blob') {
    return unit.audio.durationMs;
  }
  return Math.max(1500, Math.round((unit.text.length / 13) * 1000));
}

function useAutoAdvanceCountdown(
  state: SessionState,
  isComparingPlayback: 'idle' | 'original' | 'user',
  onNext: () => void,
) {
  const [countdownPaused, setCountdownPaused] = useState(false);
  const [countdownRemainingMs, setCountdownRemainingMs] = useState(0);
  const countdownStartRef = useRef<number>(0);
  const countdownTotalRef = useRef<number>(0);
  const rafCountdownRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafCountdownRef.current !== null) {
      cancelAnimationFrame(rafCountdownRef.current);
      rafCountdownRef.current = null;
    }

    if (
      state.phase !== 'comparing' ||
      !state.autoAdvance ||
      countdownPaused ||
      isComparingPlayback !== 'idle'
    ) {
      return;
    }

    const total = getAutoAdvanceDelayMs(state.latestScore?.score ?? null);
    countdownTotalRef.current = total;
    countdownStartRef.current = performance.now();
    setCountdownRemainingMs(total);

    const tick = (now: number) => {
      const left = Math.max(0, total - (now - countdownStartRef.current));
      setCountdownRemainingMs(left);
      if (left <= 0) {
        onNext();
        return;
      }
      rafCountdownRef.current = requestAnimationFrame(tick);
    };

    rafCountdownRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafCountdownRef.current !== null) {
        cancelAnimationFrame(rafCountdownRef.current);
        rafCountdownRef.current = null;
      }
    };
  }, [
    state.phase,
    state.autoAdvance,
    state.attemptToken,
    state.currentIndex,
    countdownPaused,
    isComparingPlayback,
    onNext,
    state.latestScore,
  ]);

  useEffect(() => {
    setCountdownPaused(false);
  }, [state.currentIndex, state.phase, state.attemptToken]);

  const countdownRatio =
    countdownTotalRef.current > 0 ? Math.max(0, countdownRemainingMs / countdownTotalRef.current) : 0;

  return { countdownPaused, setCountdownPaused, countdownRemainingMs, countdownRatio };
}

const StageStatusBanners: React.FC<{
  locale: UiLocale;
  isAdPaused: boolean;
  isError: boolean;
  errorMessage: string | null;
  onOpenMicSetup: () => void;
  onReplay: () => void;
}> = ({ locale, isAdPaused, isError, errorMessage, onOpenMicSetup, onReplay }) => (
  <>
    {isAdPaused && (
      <div
        className="flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px]"
        style={{
          backgroundColor: 'var(--semantic-close-soft)',
          borderColor: 'var(--semantic-close)',
          color: 'var(--semantic-close)',
        }}
      >
        <AlertCircle className="h-4 w-4 shrink-0" />
        <span>{t(locale, 'adPausedNotice')}</span>
      </div>
    )}

    {isError && errorMessage && (
      <div
        className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-[12.5px]"
        style={{
          backgroundColor: 'var(--semantic-missed-soft)',
          borderColor: 'var(--semantic-missed)',
          color: 'var(--semantic-missed)',
        }}
      >
        <span className="min-w-0 flex-1 break-words">{errorMessage}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {/microphone|permission|dismissed|denied/i.test(errorMessage) && (
            <button
              type="button"
              onClick={onOpenMicSetup}
              className="tactile-btn rounded-md px-2.5 py-1 text-[11.5px] font-semibold"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
            >
              {t(locale, 'micSetupBtn')}
            </button>
          )}
          <button
            type="button"
            onClick={onReplay}
            className="tactile-btn rounded-md px-2 py-1 text-[11.5px] font-medium"
            style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
          >
            {t(locale, 'retryBtn')}
          </button>
        </div>
      </div>
    )}
  </>
);

export const PracticeStage: React.FC<PracticeStageProps> = (props) => {
  const { locale, settings, state, currentUnit, isComparingPlayback, onNext } = props;
  const { countdownPaused, setCountdownPaused, countdownRemainingMs, countdownRatio } =
    useAutoAdvanceCountdown(state, isComparingPlayback, onNext);

  if (!currentUnit) {
    return (
      <EmptyLandingView
        locale={locale}
        recentSessions={props.recentSessions ?? []}
        resumingSessionId={props.resumingSessionId ?? null}
        onResumeSession={props.onResumeSession}
        onDeleteRecentSession={props.onDeleteRecentSession}
        onCaptureActiveTab={props.onCaptureActiveTab}
        onStartQuickText={props.onStartQuickText}
        onOpenGuide={props.onOpenGuide}
        onOpenMicSetup={props.onOpenMicSetup}
        onOpenSettings={props.onOpenSettings}
      />
    );
  }

  const isComparing = state.phase === 'comparing';
  const isRecording = state.phase === 'recording';
  const isSynthesizing = state.phase === 'synthesizing';
  const isPlaying = state.phase === 'playing_source';

  const sourcePeaks =
    currentUnit.audio.kind === 'tts-blob'
      ? currentUnit.audio.peaks
      : synthesizeDeterministicPeaks(currentUnit.text.length * 31 + currentUnit.index, 48);
  const sourceDurationMs = getSourceDurationMs(currentUnit);
  const scoreTier = state.latestScore ? getRewardTier(state.latestScore.score) : null;
  const showCardSheen =
    isComparing &&
    settings.rewardFeedbackMode !== 'off' &&
    (scoreTier === 'awesome' || scoreTier === 'perfect');

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onMouseEnter={() => {
        if (isComparing && state.autoAdvance && !countdownPaused) {
          setCountdownPaused(true);
        }
      }}
    >
      <PracticeMetaStrip
        locale={locale}
        settings={settings}
        currentUnit={currentUnit}
        currentIndex={state.currentIndex}
        totalUnits={state.units.length}
        tracks={props.tracks}
        activeTrackCode={props.activeTrackCode}
        blindMasked={state.blindMasked}
        isBookmarked={props.isBookmarked}
        onSelectTrack={props.onSelectTrack}
        onSelectVoicePreset={props.onSelectVoicePreset}
        onToggleBlind={props.onToggleBlind}
        onToggleBookmark={props.onToggleBookmark}
      />

      <div className="studio-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-3.5">
        <div className="shrink-0 space-y-3">
          <StageStatusBanners
            locale={locale}
            isAdPaused={state.isAdPaused}
            isError={state.phase === 'error'}
            errorMessage={state.errorMessage}
            onOpenMicSetup={props.onOpenMicSetup}
            onReplay={props.onReplay}
          />

          {isComparing && (
            <ScoreRewardBanner
              locale={locale}
              latestScore={state.latestScore}
              attemptToken={state.attemptToken}
              comboStreak={state.comboStreak}
              playbackRate={props.playbackRate}
              rewardFeedbackMode={settings.rewardFeedbackMode}
              onToggleRewardSound={props.onToggleRewardSound}
            />
          )}

          <SentenceStageCard
            locale={locale}
            currentUnit={currentUnit}
            attemptToken={state.attemptToken}
            isComparing={isComparing}
            blindMasked={state.blindMasked}
            latestScore={state.latestScore}
            scoreTier={scoreTier}
            showCardSheen={showCardSheen}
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
            currentUnit={currentUnit}
            mode={state.mode}
            isComparing={isComparing}
            isRecording={isRecording}
            isSynthesizing={isSynthesizing}
            isPlaying={isPlaying}
            sourcePeaks={sourcePeaks}
            sourceDurationMs={sourceDurationMs}
            sourceProgress={props.sourceProgress}
            userProgress={props.userProgress}
            isComparingPlayback={isComparingPlayback}
            micLevel={props.micLevel}
            recordingElapsedMs={props.recordingElapsedMs}
            userRecordingPeaks={props.userRecordingPeaks}
            userRecordingDurationMs={props.userRecordingDurationMs}
            asrMode={props.asrMode}
            liveTranscript={state.liveTranscript}
            latestScore={state.latestScore}
            onToggleRecord={props.onToggleRecord}
            onPlayOriginalOnly={props.onPlayOriginalOnly}
            onPlayUserOnly={props.onPlayUserOnly}
            onPlayCompareAB={props.onPlayCompareAB}
          />
        </div>

        <SessionScriptDeck
          locale={locale}
          sessionId={state.sessionId}
          units={state.units}
          currentIndex={state.currentIndex}
          scoresByIndex={state.scoresByIndex}
          comboStreak={state.comboStreak}
          bestComboStreak={state.bestComboStreak}
          blindMasked={state.blindMasked}
          isComparing={isComparing}
          onJumpToUnit={props.onJumpToUnit}
        />
      </div>

      <PracticeTransportDock
        locale={locale}
        mode={state.mode}
        playbackRate={props.playbackRate}
        loopTarget={state.loopTarget}
        loopIteration={state.loopIteration}
        autoAdvance={state.autoAdvance}
        isComparing={isComparing}
        isRecording={isRecording}
        isComparingPlayback={isComparingPlayback}
        hasUserRecording={Boolean(props.userRecordingPeaks)}
        countdownPaused={countdownPaused}
        countdownRemainingMs={countdownRemainingMs}
        countdownRatio={countdownRatio}
        onSetMode={props.onSetMode}
        onCycleRate={props.onCycleRate}
        onCycleLoop={props.onCycleLoop}
        onToggleAutoAdvance={props.onToggleAutoAdvance}
        onReplay={props.onReplay}
        onToggleRecord={props.onToggleRecord}
        onPlayCompareAB={props.onPlayCompareAB}
        onNext={onNext}
      />
    </div>
  );
};

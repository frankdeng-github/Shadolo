import React from 'react';
import {
  ArrowsLeftRight,
  CircleNotch,
  Play,
  ShieldCheck,
  Stop,
} from '@phosphor-icons/react';
import {
  isVideoSegmentAudio,
  type AsrPrivacyMode,
  type ScoreResult,
  type ShadowMode,
  type ShadowUnit,
  type UiLocale,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { WaveformBars } from '../WaveformBars';
import { SoftSoundWave } from './SoftSoundWave';
import { formatDurationSec, getAsrBadgeLabel, getAsrCardTag } from './practiceHelpers';

interface WaveformAndTranscriptDeckProps {
  locale: UiLocale;
  currentUnit: ShadowUnit;
  mode: ShadowMode;
  isComparing: boolean;
  isRecording: boolean;
  isSynthesizing: boolean;
  isPlaying: boolean;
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
  onToggleRecord: () => void;
  onPlayOriginalOnly: () => void;
  onPlayUserOnly: () => void;
  onPlayCompareAB: () => void;
}

const CompareAudioDrawer: React.FC<{
  locale: UiLocale;
  currentUnit: ShadowUnit;
  sourcePeaks: number[];
  sourceDurationMs: number;
  sourceProgress: number;
  userProgress: number;
  isComparingPlayback: 'idle' | 'original' | 'user';
  userRecordingPeaks: number[] | null;
  userRecordingDurationMs: number;
  asrMode: AsrPrivacyMode;
  latestScore: ScoreResult | null;
  onPlayOriginalOnly: () => void;
  onPlayUserOnly: () => void;
  onPlayCompareAB: () => void;
}> = ({
  locale,
  currentUnit,
  sourcePeaks,
  sourceDurationMs,
  sourceProgress,
  userProgress,
  isComparingPlayback,
  userRecordingPeaks,
  userRecordingDurationMs,
  asrMode,
  latestScore,
  onPlayOriginalOnly,
  onPlayUserOnly,
  onPlayCompareAB,
}) => {
  const sourceKindLabel = isVideoSegmentAudio(currentUnit.audio) ? 'Video' : 'TTS';
  const userWavePeaks = (userRecordingPeaks ?? new Array<number>(36).fill(0.14)).slice(0, 36);
  const userWaveProgress =
    isComparingPlayback === 'user' ? userProgress : userRecordingPeaks ? 1 : 0;

  return (
    <div
      className="space-y-2.5 rounded-2xl p-3"
      style={{ backgroundColor: 'var(--bg-subtle)' }}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11.5px]">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent-primary)' }} />
            <span className="font-bold">{t(locale, 'trackOriginal')}</span>
            <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
              {sourceKindLabel} · {formatDurationSec(sourceDurationMs)}
            </span>
          </div>
          <button
            type="button"
            data-sfx="play"
            onClick={onPlayOriginalOnly}
            aria-label="Play original audio"
            className="tactile-btn inline-flex h-7 w-7 items-center justify-center rounded-full"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--accent-primary-ink)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <Play className="h-3.5 w-3.5" weight="fill" />
          </button>
        </div>
        <WaveformBars
          peaks={sourcePeaks.slice(0, 36)}
          progress={isComparingPlayback === 'original' ? sourceProgress : 1}
          accent="source"
          height={24}
          compact
          label="Original audio waveform"
        />
      </div>

      <div className="h-px w-full" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11.5px]">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent-record)' }} />
            <span className="font-bold">{t(locale, 'trackYourVoice')}</span>
            <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
              {userRecordingPeaks ? formatDurationSec(userRecordingDurationMs) : t(locale, 'noAudio')}
            </span>
          </div>
          <button
            type="button"
            data-sfx="play"
            disabled={!userRecordingPeaks}
            onClick={onPlayUserOnly}
            aria-label="Play your recording"
            className="tactile-btn inline-flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--accent-record-ink)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <Play className="h-3.5 w-3.5" weight="fill" />
          </button>
        </div>
        <WaveformBars
          peaks={userWavePeaks}
          progress={userWaveProgress}
          accent="record"
          height={24}
          compact
          label="Your recording waveform"
        />
      </div>

      <button
        type="button"
        data-sfx="play"
        disabled={!userRecordingPeaks}
        onClick={onPlayCompareAB}
        className="q-button-soft flex h-9 w-full items-center justify-center gap-2 text-[12px] disabled:opacity-40"
      >
        <ArrowsLeftRight
          className="h-4 w-4"
          weight="duotone"
          style={{ color: 'var(--accent-primary-ink)' }}
        />
        <span>{t(locale, 'playABSequential')}</span>
        <span className="keycap">A</span>
      </button>

      {latestScore && (
        <div
          className="rounded-xl px-2.5 py-2 text-[12.5px]"
          style={{ backgroundColor: 'var(--bg-surface)' }}
        >
          <div
            className="mb-1 flex items-center justify-between text-[10.5px] font-semibold"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{t(locale, 'youSaidLabel')}</span>
            <span className="font-mono-tabular">{getAsrCardTag(asrMode)}</span>
          </div>
          <p className="leading-relaxed">
            {latestScore.userWords.length === 0 ? (
              <span style={{ color: 'var(--text-muted)' }}>{t(locale, 'noTranscriptHint')}</span>
            ) : (
              latestScore.userWords.map((uw, idx) => (
                <React.Fragment key={`${uw.word}-${idx}`}>
                  {idx > 0 && ' '}
                  <span
                    style={{
                      color: uw.status === 'extra' ? 'var(--text-secondary)' : 'var(--text-primary)',
                      fontStyle: uw.status === 'extra' ? 'italic' : 'normal',
                    }}
                  >
                    {uw.word}
                  </span>
                </React.Fragment>
              ))
            )}
          </p>
        </div>
      )}
    </div>
  );
};

const ActiveAudioDrawer: React.FC<{
  locale: UiLocale;
  mode: ShadowMode;
  isSynthesizing: boolean;
  isRecording: boolean;
  isPlaying: boolean;
  sourcePeaks: number[];
  sourceProgress: number;
  micLevel: number;
  recordingElapsedMs: number;
  asrMode: AsrPrivacyMode;
  liveTranscript: string;
  onToggleRecord: () => void;
}> = ({
  locale,
  mode,
  isSynthesizing,
  isRecording,
  isPlaying,
  sourcePeaks,
  sourceProgress,
  micLevel,
  recordingElapsedMs,
  asrMode,
  liveTranscript,
  onToggleRecord,
}) => {
  if (isSynthesizing) {
    return (
      <div
        className="flex items-center justify-center gap-2 rounded-2xl px-3 py-3 text-[12.5px] font-medium"
        style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
      >
        <CircleNotch
          className="h-4 w-4 animate-spin"
          weight="bold"
          style={{ color: 'var(--accent-primary)' }}
        />
        <span>{t(locale, 'synthesizingTts')}</span>
      </div>
    );
  }

  if (isRecording) {
    const idleFallback =
      asrMode === 'api' ? t(locale, 'apiAsrRecordingHint') : t(locale, 'listeningDots');
    return (
      <div
        className="space-y-2.5 rounded-2xl border p-3"
        style={{
          backgroundColor: 'var(--accent-record-soft)',
          borderColor: 'var(--accent-record)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <SoftSoundWave
              micLevel={micLevel}
              elapsedMs={recordingElapsedMs}
              active
              variant="card"
            />
            <div className="flex flex-col">
              <span
                className="text-[12px] font-bold leading-tight"
                style={{ color: 'var(--accent-record-ink)' }}
              >
                {t(locale, 'statusRecording')}
              </span>
              <span
                className="font-mono-tabular text-[11px]"
                style={{ color: 'var(--text-secondary)' }}
              >
                {formatDurationSec(recordingElapsedMs)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleRecord}
            className="tactile-btn inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold text-white"
            style={{ backgroundColor: 'var(--accent-record)' }}
          >
            <Stop className="h-3 w-3" weight="fill" />
            <span>{t(locale, 'stopAndScoreBtn')}</span>
          </button>
        </div>

        <div
          className="flex items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px]"
          style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
        >
          <p className="min-w-0 flex-1 leading-relaxed">
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {t(locale, 'youreSayingLabel')}
            </span>
            <span>{liveTranscript || idleFallback}</span>
          </p>
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: asrMode === 'local' ? 'var(--semantic-correct)' : 'var(--text-secondary)',
            }}
          >
            <ShieldCheck className="h-3 w-3" weight="duotone" />
            {getAsrBadgeLabel(locale, asrMode)}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="space-y-2 rounded-2xl px-3 py-2.5"
      style={{ backgroundColor: 'var(--bg-subtle)' }}
    >
      <WaveformBars
        peaks={sourcePeaks.slice(0, 40)}
        progress={isPlaying ? sourceProgress : 0}
        accent="source"
        height={26}
        compact
        label="Source audio progress waveform"
      />
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold" style={{ color: isPlaying ? 'var(--accent-primary-ink)' : 'var(--text-secondary)' }}>
          {isPlaying
            ? mode === 'sync-shadow'
              ? t(locale, 'statusSyncShadow')
              : t(locale, 'statusListening')
            : t(locale, 'practiceWordTapHint')}
        </span>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
          style={{
            backgroundColor: 'var(--bg-surface)',
            color: asrMode === 'local' ? 'var(--semantic-correct)' : 'var(--text-secondary)',
          }}
        >
          <ShieldCheck className="h-3 w-3" weight="duotone" />
          {getAsrBadgeLabel(locale, asrMode)}
        </span>
      </div>
    </div>
  );
};

export const WaveformAndTranscriptDeck: React.FC<WaveformAndTranscriptDeckProps> = (props) =>
  props.isComparing ? (
    <CompareAudioDrawer
      locale={props.locale}
      currentUnit={props.currentUnit}
      sourcePeaks={props.sourcePeaks}
      sourceDurationMs={props.sourceDurationMs}
      sourceProgress={props.sourceProgress}
      userProgress={props.userProgress}
      isComparingPlayback={props.isComparingPlayback}
      userRecordingPeaks={props.userRecordingPeaks}
      userRecordingDurationMs={props.userRecordingDurationMs}
      asrMode={props.asrMode}
      latestScore={props.latestScore}
      onPlayOriginalOnly={props.onPlayOriginalOnly}
      onPlayUserOnly={props.onPlayUserOnly}
      onPlayCompareAB={props.onPlayCompareAB}
    />
  ) : (
    <ActiveAudioDrawer
      locale={props.locale}
      mode={props.mode}
      isSynthesizing={props.isSynthesizing}
      isRecording={props.isRecording}
      isPlaying={props.isPlaying}
      sourcePeaks={props.sourcePeaks}
      sourceProgress={props.sourceProgress}
      micLevel={props.micLevel}
      recordingElapsedMs={props.recordingElapsedMs}
      asrMode={props.asrMode}
      liveTranscript={props.liveTranscript}
      onToggleRecord={props.onToggleRecord}
    />
  );

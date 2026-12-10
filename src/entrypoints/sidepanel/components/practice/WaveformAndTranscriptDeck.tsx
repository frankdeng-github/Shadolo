import React from 'react';
import { ArrowLeftRight, Loader2, Mic, Play, ShieldCheck, Square } from 'lucide-react';
import {
  isVideoSegmentAudio,
  type AsrPrivacyMode,
  type ScoreResult,
  type ShadowMode,
  type ShadowUnit,
  type UiLocale,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { LiveMicMeter, WaveformBars } from '../WaveformBars';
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

function getLiveStatusText(
  locale: UiLocale,
  mode: ShadowMode,
  isSynthesizing: boolean,
  isRecording: boolean,
  isPlaying: boolean,
  recordingElapsedMs: number,
): string {
  if (isSynthesizing) return t(locale, 'statusPreparing');
  if (isRecording) return `${t(locale, 'statusRecording')} · ${formatDurationSec(recordingElapsedMs)}`;
  if (isPlaying) {
    return mode === 'sync-shadow' ? t(locale, 'statusSyncShadow') : t(locale, 'statusListening');
  }
  return t(locale, 'statusReady');
}

function getLiveStatusDotColor(isRecording: boolean, isPlaying: boolean): string {
  if (isRecording) return 'var(--accent-record)';
  if (isPlaying) return 'var(--accent-source)';
  return 'var(--text-muted)';
}

const CompareWaveformDeck: React.FC<{
  locale: UiLocale;
  currentUnit: ShadowUnit;
  sourcePeaks: number[];
  sourceDurationMs: number;
  sourceProgress: number;
  userProgress: number;
  isComparingPlayback: 'idle' | 'original' | 'user';
  userRecordingPeaks: number[] | null;
  userRecordingDurationMs: number;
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
  onPlayOriginalOnly,
  onPlayUserOnly,
  onPlayCompareAB,
}) => {
  const sourceKindLabel = isVideoSegmentAudio(currentUnit.audio) ? 'Video' : 'TTS';
  const userWavePeaks = (userRecordingPeaks ?? new Array<number>(48).fill(0.1)).slice(0, 48);
  const userWaveProgress =
    isComparingPlayback === 'user' ? userProgress : userRecordingPeaks ? 1 : 0;

  return (
    <div
      className="space-y-3 rounded-xl border p-3.5"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12px]">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent-source)' }} />
            <span className="font-semibold">{t(locale, 'trackOriginal')}</span>
            <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
              ({sourceKindLabel} · {formatDurationSec(sourceDurationMs)})
            </span>
          </div>
          <button
            type="button"
            onClick={onPlayOriginalOnly}
            aria-label="Play original audio"
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full border"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent-source)' }}
          >
            <Play className="h-3.5 w-3.5" fill="currentColor" />
          </button>
        </div>
        <WaveformBars
          peaks={sourcePeaks.slice(0, 48)}
          progress={isComparingPlayback === 'original' ? sourceProgress : 1}
          accent="source"
          height={32}
          label="Original audio waveform"
        />
      </div>

      <div className="h-px w-full" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12px]">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent-record)' }} />
            <span className="font-semibold">{t(locale, 'trackYourVoice')}</span>
            <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
              ({userRecordingPeaks ? formatDurationSec(userRecordingDurationMs) : t(locale, 'noAudio')})
            </span>
          </div>
          <button
            type="button"
            disabled={!userRecordingPeaks}
            onClick={onPlayUserOnly}
            aria-label="Play your recording"
            className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full border disabled:opacity-35"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent-record)' }}
          >
            <Play className="h-3.5 w-3.5" fill="currentColor" />
          </button>
        </div>
        <WaveformBars
          peaks={userWavePeaks}
          progress={userWaveProgress}
          accent="record"
          height={32}
          label="Your recording waveform"
        />
      </div>

      <button
        type="button"
        disabled={!userRecordingPeaks}
        onClick={onPlayCompareAB}
        className="tactile-btn hover-surface flex h-9 w-full items-center justify-center gap-2 rounded-lg border text-[12.5px] font-medium disabled:opacity-40"
        style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-strong)' }}
      >
        <ArrowLeftRight className="h-3.5 w-3.5" style={{ color: 'var(--accent-source)' }} />
        <span>{t(locale, 'playABSequential')}</span>
        <span className="keycap">A</span>
      </button>
    </div>
  );
};

const ActiveWaveformDeck: React.FC<{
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
  onToggleRecord,
}) => (
  <div
    className="space-y-2.5 rounded-xl border p-3.5"
    style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
  >
    {isSynthesizing ? (
      <div className="flex h-10 items-center justify-center gap-2 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent-source)' }} />
        <span>{t(locale, 'synthesizingTts')}</span>
      </div>
    ) : (
      <WaveformBars
        peaks={sourcePeaks}
        progress={isPlaying ? sourceProgress : isRecording ? 1 : 0}
        accent="source"
        height={38}
        label="Source audio progress waveform"
      />
    )}

    <div className="flex items-center gap-2">
      <Mic
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: isRecording ? 'var(--accent-record)' : 'var(--text-muted)' }}
      />
      <LiveMicMeter level={micLevel} active={isRecording} />
    </div>

    <div className="flex items-center justify-between gap-2 text-[11.5px]">
      <div className="flex items-center gap-1.5 font-mono-tabular">
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: getLiveStatusDotColor(isRecording, isPlaying) }}
        />
        <span style={{ color: 'var(--text-primary)' }}>
          {getLiveStatusText(locale, mode, isSynthesizing, isRecording, isPlaying, recordingElapsedMs)}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        {isRecording && (
          <button
            type="button"
            onClick={onToggleRecord}
            className="tactile-btn inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold"
            style={{ backgroundColor: 'var(--accent-record)', color: '#FFFFFF' }}
          >
            <Square className="h-2.5 w-2.5" fill="currentColor" />
            <span>{t(locale, 'stopAndScoreBtn')}</span>
          </button>
        )}
        <span
          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: asrMode === 'local' ? 'var(--semantic-correct)' : 'var(--text-secondary)',
          }}
        >
          <ShieldCheck className="h-3 w-3" />
          {getAsrBadgeLabel(locale, asrMode)}
        </span>
      </div>
    </div>
  </div>
);

const TranscriptReadoutCard: React.FC<{
  locale: UiLocale;
  isComparing: boolean;
  isRecording: boolean;
  asrMode: AsrPrivacyMode;
  liveTranscript: string;
  latestScore: ScoreResult | null;
}> = ({ locale, isComparing, isRecording, asrMode, liveTranscript, latestScore }) => {
  if (isComparing && latestScore) {
    return (
      <div
        className="rounded-xl border p-3.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="mb-1.5 flex items-center justify-between text-[10.5px] font-mono-tabular uppercase tracking-wider"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>{t(locale, 'youSaidLabel')}</span>
          <span>{getAsrCardTag(asrMode)}</span>
        </div>
        <p className="text-[13.5px] leading-relaxed">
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
    );
  }

  const idleFallback = isRecording
    ? asrMode === 'api'
      ? t(locale, 'apiAsrRecordingHint')
      : t(locale, 'listeningDots')
    : '—';

  return (
    <div
      className="rounded-xl border px-3.5 py-2.5 text-[13px]"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-secondary)',
      }}
    >
      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
        {t(locale, 'youreSayingLabel')}
      </span>
      <span>{liveTranscript || idleFallback}</span>
    </div>
  );
};

export const WaveformAndTranscriptDeck: React.FC<WaveformAndTranscriptDeckProps> = (props) => (
  <>
    {props.isComparing ? (
      <CompareWaveformDeck
        locale={props.locale}
        currentUnit={props.currentUnit}
        sourcePeaks={props.sourcePeaks}
        sourceDurationMs={props.sourceDurationMs}
        sourceProgress={props.sourceProgress}
        userProgress={props.userProgress}
        isComparingPlayback={props.isComparingPlayback}
        userRecordingPeaks={props.userRecordingPeaks}
        userRecordingDurationMs={props.userRecordingDurationMs}
        onPlayOriginalOnly={props.onPlayOriginalOnly}
        onPlayUserOnly={props.onPlayUserOnly}
        onPlayCompareAB={props.onPlayCompareAB}
      />
    ) : (
      <ActiveWaveformDeck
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
        onToggleRecord={props.onToggleRecord}
      />
    )}

    <TranscriptReadoutCard
      locale={props.locale}
      isComparing={props.isComparing}
      isRecording={props.isRecording}
      asrMode={props.asrMode}
      liveTranscript={props.liveTranscript}
      latestScore={props.latestScore}
    />
  </>
);

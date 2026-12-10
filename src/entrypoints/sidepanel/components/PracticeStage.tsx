import React, { useEffect, useRef, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import * as Tooltip from '@radix-ui/react-tooltip';
import * as Select from '@radix-ui/react-select';
import {
  ArrowLeftRight,
  Bookmark,
  ChevronDown,
  Eye,
  EyeOff,
  FileText,
  Mic,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Square,
  Volume2,
  Youtube,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type {
  AsrPrivacyMode,
  CaptionTrackInfo,
  LoopSetting,
  ShadowMode,
  ShadowUnit,
} from '../../../core/types';
import { getAutoAdvanceDelayMs, type SessionState } from '../../../core/session-machine';
import { LiveMicMeter, WaveformBars } from './WaveformBars';
import { synthesizeDeterministicPeaks } from '../../../audio/waveform';

interface PracticeStageProps {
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
  onCaptureActiveTab: () => void;
  onStartQuickText: (text: string) => void;
  onSelectTrack: (langCode: string) => void;
  onToggleBlind: () => void;
  onToggleBookmark: () => void;
  onReplay: () => void;
  onToggleRecord: () => void;
  onPlayOriginalOnly: () => void;
  onPlayUserOnly: () => void;
  onPlayCompareAB: () => void;
  onNext: () => void;
  onSetMode: (mode: ShadowMode) => void;
  onCycleRate: () => void;
  onCycleLoop: () => void;
  onToggleAutoAdvance: (enabled: boolean) => void;
  onOpenSettings: () => void;
}

function formatMs(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatDurationSec(ms: number): string {
  return `${(Math.max(100, ms) / 1000).toFixed(1)}s`;
}

export const PracticeStage: React.FC<PracticeStageProps> = ({
  state,
  currentUnit,
  tracks,
  activeTrackCode,
  playbackRate,
  sourceProgress,
  userProgress,
  isComparingPlayback,
  micLevel,
  recordingElapsedMs,
  userRecordingPeaks,
  userRecordingDurationMs,
  asrMode,
  isBookmarked,
  onCaptureActiveTab,
  onStartQuickText,
  onSelectTrack,
  onToggleBlind,
  onToggleBookmark,
  onReplay,
  onToggleRecord,
  onPlayOriginalOnly,
  onPlayUserOnly,
  onPlayCompareAB,
  onNext,
  onSetMode,
  onCycleRate,
  onCycleLoop,
  onToggleAutoAdvance,
  onOpenSettings,
}) => {
  const [quickPaste, setQuickPaste] = useState('');
  const [countdownPaused, setCountdownPaused] = useState(false);
  const [countdownRemainingMs, setCountdownRemainingMs] = useState(0);
  const countdownStartRef = useRef<number>(0);
  const countdownTotalRef = useRef<number>(0);
  const rafCountdownRef = useRef<number | null>(null);

  // Auto-advance countdown during comparing phase (hover pauses permanently for this sentence)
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
      const elapsed = now - countdownStartRef.current;
      const left = Math.max(0, total - elapsed);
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
  }, [state.phase, state.autoAdvance, state.attemptToken, state.currentIndex, countdownPaused, isComparingPlayback, onNext, state.latestScore]);

  // Reset hover-pause when entering a new sentence or phase
  useEffect(() => {
    setCountdownPaused(false);
  }, [state.currentIndex, state.phase, state.attemptToken]);

  // Empty welcome state when nothing is loaded yet
  if (!currentUnit) {
    return (
      <div className="flex flex-1 flex-col justify-between p-4">
        <div className="space-y-4">
          <div
            className="rounded-xl border p-5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="mb-2 flex items-center gap-2">
              <span
                className="inline-flex h-6 w-6 items-center justify-center rounded-md"
                style={{ backgroundColor: 'var(--accent-source-soft)', color: 'var(--accent-source)' }}
              >
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.85} />
              </span>
              <h2 className="text-[15px] font-semibold tracking-tight">Ready to shadow</h2>
            </div>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Open a YouTube video with captions, highlight any sentence on a webpage, or extract
              the current article directly into one unified shadowing loop.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={onCaptureActiveTab}
                className="tactile-btn flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-[13.5px] font-medium"
                style={{
                  backgroundColor: 'var(--text-primary)',
                  color: 'var(--bg-canvas)',
                }}
              >
                <Play className="h-4 w-4" strokeWidth={2} />
                Load Active YouTube / Article
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="tactile-btn hover-surface flex h-9 w-full items-center justify-center gap-2 rounded-xl border px-3 text-[12.5px] font-medium"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Configure TTS Voice (OpenAI / Azure / Local)
              </button>
            </div>
          </div>

          <div
            className="rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <label
              htmlFor="shadolo-quick-paste"
              className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              Quick Practice Scratchpad
            </label>
            <textarea
              id="shadolo-quick-paste"
              rows={3}
              value={quickPaste}
              onChange={(e) => setQuickPaste(e.target.value)}
              placeholder="Paste any English, Chinese, or Japanese sentence to synthesize and shadow immediately…"
              className="w-full resize-none rounded-lg border p-2.5 text-[13px] leading-relaxed focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="mt-2.5 flex items-center justify-between">
              <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Auto-detects language & splits sentences
              </span>
              <button
                type="button"
                disabled={quickPaste.trim().length < 2}
                onClick={() => {
                  const text = quickPaste.trim();
                  if (text) {
                    onStartQuickText(text);
                    setQuickPaste('');
                  }
                }}
                className="tactile-btn rounded-lg px-3 py-1.5 text-[12.5px] font-medium disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--accent-source)',
                  color: '#FFFFFF',
                }}
              >
                Shadow Text
              </button>
            </div>
          </div>
        </div>

        <div
          className="rounded-xl border px-3.5 py-2.5 text-[11.5px]"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          Tip: Select text on any webpage and click the floating <strong>Shadow</strong> pill, or
          hold <span className="keycap">Shift</span> + <span className="keycap">Space</span> for
          Push-to-Talk.
        </div>
      </div>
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

  const sourceDurationMs =
    currentUnit.audio.kind === 'youtube-segment'
      ? Math.max(500, currentUnit.audio.endMs - currentUnit.audio.startMs)
      : currentUnit.audio.kind === 'tts-blob'
        ? currentUnit.audio.durationMs
        : Math.max(1500, Math.round((currentUnit.text.length / 13) * 1000));

  const scoreValue = state.latestScore?.score ?? null;
  const scoreColor =
    scoreValue === null
      ? 'var(--text-primary)'
      : scoreValue >= 80
        ? 'var(--semantic-correct)'
        : scoreValue >= 55
          ? 'var(--semantic-close)'
          : 'var(--semantic-missed)';

  const scoreBadgeText =
    scoreValue === null
      ? 'Recording ready'
      : scoreValue >= 85
        ? 'Strong cadence'
        : scoreValue >= 65
          ? 'Solid rhythm'
          : 'Needs another pass';

  const countdownRatio =
    countdownTotalRef.current > 0 ? Math.max(0, countdownRemainingMs / countdownTotalRef.current) : 0;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onMouseEnter={() => {
        if (isComparing && state.autoAdvance && !countdownPaused) {
          setCountdownPaused(true);
        }
      }}
    >
      {/* Slim Source Meta Strip */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="inline-flex max-w-[210px] items-center gap-1.5 truncate rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            title={currentUnit.sourceTitle}
          >
            {currentUnit.sourceKind === 'youtube' ? (
              <Youtube className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-record)' }} />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-source)' }} />
            )}
            <span className="truncate">
              {currentUnit.audio.kind === 'youtube-segment'
                ? `YouTube · ${currentUnit.lang} · ${formatMs(currentUnit.audio.startMs)}`
                : currentUnit.audio.kind === 'tts-blob'
                  ? `TTS · ${currentUnit.audio.provider} · Cached`
                  : `Quick Voice · ${currentUnit.lang}`}
            </span>
          </span>

          {tracks.length > 1 && (
            <Select.Root value={activeTrackCode || tracks[0]?.languageCode || ''} onValueChange={onSelectTrack}>
              <Select.Trigger
                aria-label="Caption track"
                className="tactile-btn inline-flex h-6 items-center gap-0.5 rounded-md border px-1.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Select.Value />
                <ChevronDown className="h-3 w-3" />
              </Select.Trigger>
              <Select.Portal>
                <Select.Content
                  position="popper"
                  sideOffset={4}
                  className="radix-pop-content z-50 overflow-hidden rounded-lg border p-1 shadow-lg"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <Select.Viewport>
                    {tracks.map((track) => (
                      <Select.Item
                        key={`${track.languageCode}-${track.isAutoGenerated}`}
                        value={track.languageCode}
                        className="cursor-pointer rounded-md px-2.5 py-1.5 text-[12px] outline-none data-[highlighted]:bg-[var(--bg-subtle)]"
                      >
                        <Select.ItemText>
                          {track.name} ({track.languageCode})
                        </Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className="font-mono-tabular rounded-md px-1.5 py-0.5 text-[11.5px] font-medium"
            style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
          >
            {String(state.currentIndex + 1).padStart(2, '0')} / {String(state.units.length).padStart(2, '0')}
          </span>

          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                onClick={onToggleBlind}
                aria-label="Toggle blind listen mask"
                aria-pressed={state.blindMasked}
                className="tactile-btn hover-surface inline-flex h-7 items-center gap-1 rounded-lg border px-1.5 text-[11px]"
                style={{
                  backgroundColor: state.blindMasked ? 'var(--text-primary)' : 'var(--bg-surface)',
                  color: state.blindMasked ? 'var(--bg-canvas)' : 'var(--text-secondary)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {state.blindMasked ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span className="font-mono-tabular text-[10px]">B</span>
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                sideOffset={6}
                className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
                style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
              >
                Blind Listen Mask (B)
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                onClick={onToggleBookmark}
                aria-label={isBookmarked ? 'Remove from Vault' : 'Save to Vault'}
                aria-pressed={isBookmarked}
                className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-lg border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: isBookmarked ? 'var(--accent-source)' : 'var(--text-secondary)',
                }}
              >
                <Bookmark
                  className="h-3.5 w-3.5"
                  fill={isBookmarked ? 'currentColor' : 'none'}
                  strokeWidth={1.8}
                />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                sideOffset={6}
                className="radix-pop-content z-50 rounded-md px-2 py-1 text-[11px] shadow-md"
                style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
              >
                {isBookmarked ? 'Saved in Vault' : 'Save hard sentence to Vault'}
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </div>
      </div>

      {/* Main Scrollable Stage */}
      <div className="studio-scroll flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
        {state.isAdPaused && (
          <div
            className="flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px]"
            style={{
              backgroundColor: 'var(--semantic-close-soft)',
              borderColor: 'var(--semantic-close)',
              color: 'var(--semantic-close)',
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>YouTube ad playing — Shadolo paused automatically until the video resumes.</span>
          </div>
        )}

        {state.phase === 'error' && state.errorMessage && (
          <div
            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-[12.5px]"
            style={{
              backgroundColor: 'var(--semantic-missed-soft)',
              borderColor: 'var(--semantic-missed)',
              color: 'var(--semantic-missed)',
            }}
          >
            <span>{state.errorMessage}</span>
            <button
              type="button"
              onClick={onReplay}
              className="tactile-btn shrink-0 rounded-md px-2 py-1 text-[11.5px] font-medium"
              style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
            >
              Retry
            </button>
          </div>
        )}

        {/* Compare Score Header (Screen 2) */}
        {isComparing && (
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-baseline gap-3">
              <span
                className="font-mono-tabular text-[34px] font-bold leading-none tracking-tight"
                style={{ color: scoreColor }}
              >
                {scoreValue !== null ? `${scoreValue}%` : 'A/B'}
              </span>
              <div className="flex flex-col">
                <span className="text-[13px] font-semibold">
                  {state.latestScore
                    ? `${state.latestScore.matchedCount} / ${state.latestScore.totalCount} words matched`
                    : 'Audio comparison ready'}
                </span>
                <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  {scoreBadgeText}
                </span>
              </div>
            </div>
            <span
              className="font-mono-tabular rounded-lg border px-2 py-1 text-[11.5px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {playbackRate.toFixed(2).replace(/\.00$/, '.0')}x
            </span>
          </div>
        )}

        {/* Primary Sentence Card (Active or Original Word Diff) */}
        <div
          className="rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {isComparing && state.latestScore ? (
            <>
              <div className="mb-2.5 flex items-center justify-between text-[11px]">
                <span
                  className="font-mono-tabular font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Original Diff
                </span>
                <div className="flex items-center gap-2.5" style={{ color: 'var(--text-secondary)' }}>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--semantic-correct)' }} />
                    Match
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--semantic-close)' }} />
                    Close
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--semantic-missed)' }} />
                    Missed
                  </span>
                </div>
              </div>
              <p className="text-[17px] font-medium leading-[1.6] tracking-[-0.01em] break-words">
                {state.latestScore.words.map((item, idx) => (
                  <React.Fragment key={`${item.word}-${idx}`}>
                    {idx > 0 && ' '}
                    <span
                      style={{
                        color:
                          item.status === 'correct'
                            ? 'var(--semantic-correct)'
                            : item.status === 'close'
                              ? 'var(--semantic-close)'
                              : 'var(--semantic-missed)',
                        textDecorationLine:
                          item.status === 'missed'
                            ? 'line-through'
                            : item.status === 'close'
                              ? 'underline'
                              : 'none',
                        textDecorationStyle: item.status === 'close' ? 'dotted' : 'solid',
                        textUnderlineOffset: '3px',
                      }}
                    >
                      {item.word}
                    </span>
                  </React.Fragment>
                ))}
              </p>
            </>
          ) : (
            <div className="relative">
              {state.blindMasked ? (
                <button
                  type="button"
                  onClick={onToggleBlind}
                  className="w-full py-3 text-left"
                >
                  <p
                    className="select-none text-[18px] font-medium leading-[1.55] tracking-[-0.01em] blur-[6px]"
                    aria-hidden="true"
                  >
                    {currentUnit.text}
                  </p>
                  <span
                    className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    Blind listening active — click or press B to reveal
                  </span>
                </button>
              ) : (
                <p className="text-[18px] font-medium leading-[1.55] tracking-[-0.01em] break-words">
                  {currentUnit.text}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Acoustic Waveform Deck — Active Mode vs Compare Dual-Track A/B Mode */}
        {isComparing ? (
          <div
            className="space-y-3 rounded-xl border p-3.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {/* Track A: Original */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[12px]">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent-source)' }} />
                  <span className="font-semibold">Original</span>
                  <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
                    ({currentUnit.audio.kind === 'youtube-segment' ? 'Video' : 'TTS'} · {formatDurationSec(sourceDurationMs)})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onPlayOriginalOnly}
                  aria-label="Play original audio"
                  className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent-source)',
                  }}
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

            {/* Track B: User Recording */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[12px]">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent-record)' }} />
                  <span className="font-semibold">Your Voice</span>
                  <span className="font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
                    ({userRecordingPeaks ? formatDurationSec(userRecordingDurationMs) : 'No audio'})
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!userRecordingPeaks}
                  onClick={onPlayUserOnly}
                  aria-label="Play your recording"
                  className="tactile-btn hover-surface inline-flex h-7 w-7 items-center justify-center rounded-full border disabled:opacity-35"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent-record)',
                  }}
                >
                  <Play className="h-3.5 w-3.5" fill="currentColor" />
                </button>
              </div>
              <WaveformBars
                peaks={(userRecordingPeaks ?? new Array<number>(48).fill(0.1)).slice(0, 48)}
                progress={isComparingPlayback === 'user' ? userProgress : userRecordingPeaks ? 1 : 0}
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
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" style={{ color: 'var(--accent-source)' }} />
              <span>Play A → B Sequential</span>
              <span className="keycap">A</span>
            </button>
          </div>
        ) : (
          <div
            className="space-y-2.5 rounded-xl border p-3.5"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {isSynthesizing ? (
              <div className="flex h-10 items-center justify-center gap-2 text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--accent-source)' }} />
                <span>Synthesizing natural audio…</span>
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

            <div className="flex items-center justify-between text-[11.5px]">
              <div className="flex items-center gap-1.5 font-mono-tabular">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: isRecording
                      ? 'var(--accent-record)'
                      : isPlaying
                        ? 'var(--accent-source)'
                        : 'var(--text-muted)',
                  }}
                />
                <span style={{ color: 'var(--text-primary)' }}>
                  {isSynthesizing
                    ? 'Preparing TTS'
                    : isRecording
                      ? `Recording · ${formatDurationSec(recordingElapsedMs)}`
                      : isPlaying
                        ? state.mode === 'sync-shadow'
                          ? 'Sync Shadowing…'
                          : 'Listening to source…'
                        : 'Ready'}
                </span>
              </div>

              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: asrMode === 'local' ? 'var(--semantic-correct)' : 'var(--text-secondary)',
                }}
              >
                <ShieldCheck className="h-3 w-3" />
                {asrMode === 'local'
                  ? 'On-device ASR'
                  : asrMode === 'cloud'
                    ? 'Chrome Cloud ASR'
                    : 'Audio-only'}
              </span>
            </div>
          </div>
        )}

        {/* Live Transcript / You Said Card */}
        {isComparing && state.latestScore ? (
          <div
            className="rounded-xl border p-3.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-mono-tabular uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              <span>You Said</span>
              <span>{asrMode === 'local' ? 'ASR · Local' : asrMode === 'cloud' ? 'ASR · Cloud' : 'Audio'}</span>
            </div>
            <p className="text-[13.5px] leading-relaxed">
              {state.latestScore.userWords.length === 0 ? (
                <span style={{ color: 'var(--text-muted)' }}>
                  (No speech transcript captured — listen to Your Voice above)
                </span>
              ) : (
                state.latestScore.userWords.map((uw, idx) => (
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
        ) : (
          <div
            className="rounded-xl border px-3.5 py-2.5 text-[13px]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
              You&apos;re saying:{' '}
            </span>
            <span>{state.liveTranscript || (isRecording ? 'Listening…' : '—')}</span>
          </div>
        )}
      </div>

      {/* Pinned Bottom Transport Dock */}
      <div
        className="shrink-0 border-t px-3.5 pb-3 pt-2.5"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* GPU-composited scaleX auto-advance countdown bar */}
        {isComparing && state.autoAdvance && (
          <div className="mb-2.5 space-y-1">
            <div className="h-[2.5px] w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-subtle)' }}>
              <div
                className="countdown-bar-fill h-full w-full"
                style={{
                  backgroundColor: 'var(--text-primary)',
                  transform: `scaleX(${countdownPaused ? countdownRatio : countdownRatio})`,
                }}
              />
            </div>
            <div className="flex items-center justify-between font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-secondary)' }}>
              <span>
                {countdownPaused
                  ? 'Countdown paused while reviewing'
                  : `Next in ${(countdownRemainingMs / 1000).toFixed(1)}s · hover to pause`}
              </span>
              {state.loopTarget !== 1 && (
                <span>
                  Loop {state.loopIteration}/{state.loopTarget === 'infinite' ? '∞' : state.loopTarget}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Row 1: Instrument Strip */}
        <div className="mb-2.5 flex items-center justify-between gap-1.5">
          <div
            className="inline-flex rounded-lg border p-0.5 text-[11.5px] font-medium"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-subtle)',
            }}
            role="group"
            aria-label="Shadowing mode"
          >
            <button
              type="button"
              onClick={() => onSetMode('listen-repeat')}
              className="rounded-md px-2 py-1"
              style={{
                backgroundColor: state.mode === 'listen-repeat' ? 'var(--bg-surface)' : 'transparent',
                color: state.mode === 'listen-repeat' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              Listen &amp; Repeat
            </button>
            <button
              type="button"
              onClick={() => onSetMode('sync-shadow')}
              className="rounded-md px-2 py-1"
              style={{
                backgroundColor: state.mode === 'sync-shadow' ? 'var(--bg-surface)' : 'transparent',
                color: state.mode === 'sync-shadow' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              Sync Shadow
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCycleRate}
              title="Cycle playback speed"
              className="tactile-btn hover-border font-mono-tabular h-7 rounded-lg border px-2 text-[11.5px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {playbackRate.toFixed(2).replace(/\.00$/, '.0')}x
            </button>

            <button
              type="button"
              onClick={onCycleLoop}
              title="Cycle repeat count per sentence"
              className="tactile-btn hover-border font-mono-tabular h-7 rounded-lg border px-2 text-[11.5px] font-medium"
              style={{
                backgroundColor: state.loopTarget === 1 ? 'var(--bg-surface)' : 'var(--accent-source-soft)',
                borderColor: state.loopTarget === 1 ? 'var(--border-subtle)' : 'var(--accent-source)',
                color: state.loopTarget === 1 ? 'var(--text-primary)' : 'var(--accent-source)',
              }}
            >
              {state.loopTarget === 'infinite' ? '∞' : `${state.loopTarget}x`}
            </button>

            <label
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[11.5px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>Auto</span>
              <Switch.Root
                checked={state.autoAdvance}
                onCheckedChange={onToggleAutoAdvance}
                aria-label="Auto-continue to next sentence"
                className="relative h-4 w-7 rounded-full transition-colors"
                style={{
                  backgroundColor: state.autoAdvance ? 'var(--accent-source)' : 'var(--border-strong)',
                }}
              >
                <Switch.Thumb
                  className="block h-3 w-3 rounded-full bg-white shadow transition-transform"
                  style={{
                    transform: state.autoAdvance ? 'translateX(14px)' : 'translateX(2px)',
                  }}
                />
              </Switch.Root>
            </label>
          </div>
        </div>

        {/* Row 2: Primary Transport Row */}
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={onReplay}
            className="tactile-btn hover-surface flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11.5px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.9} />
            <span className="inline-flex items-center gap-1">
              Replay <span className="keycap">R</span>
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleRecord}
            className="tactile-btn flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11.5px] font-semibold"
            style={{
              backgroundColor: isRecording ? 'var(--accent-record)' : 'var(--text-primary)',
              color: isRecording ? '#FFFFFF' : 'var(--bg-canvas)',
            }}
          >
            {isRecording ? (
              <Square className="h-3.5 w-3.5" fill="currentColor" />
            ) : (
              <Mic className="h-3.5 w-3.5" strokeWidth={2} />
            )}
            <span className="inline-flex items-center gap-1">
              {isRecording ? 'Stop' : isComparing ? 'Retry' : 'Speak'}
              <span className="keycap keycap-inverse">Space</span>
            </span>
          </button>

          <button
            type="button"
            disabled={!userRecordingPeaks}
            onClick={onPlayCompareAB}
            className="tactile-btn hover-surface flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11.5px] font-medium disabled:opacity-40"
            style={{
              backgroundColor: isComparingPlayback !== 'idle' ? 'var(--accent-source-soft)' : 'var(--bg-surface)',
              borderColor: isComparingPlayback !== 'idle' ? 'var(--accent-source)' : 'var(--border-subtle)',
              color: isComparingPlayback !== 'idle' ? 'var(--accent-source)' : 'var(--text-primary)',
            }}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.9} />
            <span className="inline-flex items-center gap-1">
              Compare <span className="keycap">A</span>
            </span>
          </button>

          <button
            type="button"
            onClick={onNext}
            className="tactile-btn hover-surface flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11.5px] font-medium"
            style={{
              backgroundColor: isComparing ? 'var(--text-primary)' : 'var(--bg-surface)',
              color: isComparing ? 'var(--bg-canvas)' : 'var(--text-primary)',
              borderColor: isComparing ? 'var(--text-primary)' : 'var(--border-subtle)',
            }}
          >
            <SkipForward className="h-3.5 w-3.5" strokeWidth={1.9} />
            <span className="inline-flex items-center gap-1">
              Next <span className={isComparing ? 'keycap keycap-inverse' : 'keycap'}>N</span>
            </span>
          </button>
        </div>

        <p className="mt-2 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Hold <strong style={{ color: 'var(--text-secondary)' }}>Shift+Space</strong> anywhere for Push-to-Talk
        </p>
      </div>
    </div>
  );
};

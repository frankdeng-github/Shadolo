import React, { useEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import * as Switch from '@radix-ui/react-switch';
import * as Tooltip from '@radix-ui/react-tooltip';
import * as Select from '@radix-ui/react-select';
import {
  ArrowLeftRight,
  Ban,
  Bookmark,
  BookmarkPlus,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  FileText,
  Film,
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
import {
  getAudioVideoPlatform,
  getVideoPlatformLabel,
  isVideoSegmentAudio,
  type AsrPrivacyMode,
  type CaptionTrackInfo,
  type MistakeWordEntry,
  type ShadowMode,
  type ShadowUnit,
  type UiLocale,
  type UserSettings,
} from '../../../core/types';
import { t } from '../../../core/i18n';
import { buildMistakeId, normalizeMistakeWord } from '../../../core/mistakes';
import {
  formatShortVoiceLabel,
  getGeminiQuickVoiceOptions,
  getGoogleCloudQuickVoiceOptions,
  getQuickVoiceOptions,
} from '../../../tts/voice-presets';
import { getAutoAdvanceDelayMs, type SessionState } from '../../../core/session-machine';
import { getRewardTier } from '../../../core/rewards';
import { LiveMicMeter, WaveformBars } from './WaveformBars';
import { ScoreRewardBanner } from './ScoreRewardBanner';
import { synthesizeDeterministicPeaks } from '../../../audio/waveform';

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
  onSetMode: (mode: ShadowMode) => void;
  onCycleRate: () => void;
  onCycleLoop: () => void;
  onToggleAutoAdvance: (enabled: boolean) => void;
  onToggleRewardSound: () => void;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
  onOpenMicSetup: () => void;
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

function renderHighlightedText(text: string, focusWord: string): React.ReactNode {
  const target = normalizeMistakeWord(focusWord);
  if (!target) return text;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(re);
  return parts.map((part, idx) =>
    normalizeMistakeWord(part) === target ? (
      <mark
        key={idx}
        className="rounded px-1 py-0.5"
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

export const PracticeStage: React.FC<PracticeStageProps> = ({
  locale,
  settings,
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
  mistakeWordsMap,
  lastAutoCapturedWords,
  onCaptureActiveTab,
  onStartQuickText,
  onSelectTrack,
  onSelectVoicePreset,
  onToggleBlind,
  onToggleBookmark,
  onSpeakWord,
  onToggleMistakeWord,
  onIgnoreMistakeWord,
  onOpenMistakesTab,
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
  onToggleRewardSound,
  onOpenSettings,
  onOpenGuide,
  onOpenMicSetup,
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
              <h2 className="text-[15px] font-semibold tracking-tight">{t(locale, 'readyTitle')}</h2>
            </div>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t(locale, 'readyDesc')}
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={onCaptureActiveTab}
                className="tactile-btn flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-[13px] font-medium"
                style={{
                  backgroundColor: 'var(--text-primary)',
                  color: 'var(--bg-canvas)',
                }}
              >
                <Play className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="truncate">{t(locale, 'loadActiveTab')}</span>
              </button>
              <button
                type="button"
                onClick={onOpenGuide}
                className="tactile-btn hover-surface flex h-9 w-full items-center justify-center gap-2 rounded-xl border px-3 text-[12.5px] font-medium"
                style={{
                  borderColor: 'var(--accent-source)',
                  backgroundColor: 'var(--accent-source-soft)',
                  color: 'var(--accent-source)',
                }}
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t(locale, 'readGuideBtn')}</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenMicSetup}
                  className="tactile-btn hover-surface flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Mic className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t(locale, 'micSetupBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="tactile-btn hover-surface flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span className="truncate">{t(locale, 'configureTtsBtn')}</span>
                </button>
              </div>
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
              {t(locale, 'quickScratchpadLabel')}
            </label>
            <textarea
              id="shadolo-quick-paste"
              rows={3}
              value={quickPaste}
              onChange={(e) => setQuickPaste(e.target.value)}
              placeholder={t(locale, 'quickScratchpadPlaceholder')}
              className="w-full resize-none rounded-lg border p-2.5 text-[13px] leading-relaxed focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {t(locale, 'autoDetectHint')}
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
                className="tactile-btn shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-medium disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--accent-source)',
                  color: '#FFFFFF',
                }}
              >
                {t(locale, 'shadowTextBtn')}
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
          {t(locale, 'welcomeFooterTip')}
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
    isVideoSegmentAudio(currentUnit.audio)
      ? Math.max(500, currentUnit.audio.endMs - currentUnit.audio.startMs)
      : currentUnit.audio.kind === 'tts-blob'
        ? currentUnit.audio.durationMs
        : Math.max(1500, Math.round((currentUnit.text.length / 13) * 1000));

  const scoreValue = state.latestScore?.score ?? null;
  const scoreTier = scoreValue !== null ? getRewardTier(scoreValue) : null;
  const showCardSheen =
    isComparing &&
    settings.rewardFeedbackMode !== 'off' &&
    (scoreTier === 'awesome' || scoreTier === 'perfect');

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
            ) : currentUnit.sourceKind === 'netflix' ? (
              <Film className="h-3.5 w-3.5 shrink-0" style={{ color: '#E50914' }} />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-source)' }} />
            )}
            <span className="truncate">
              {isVideoSegmentAudio(currentUnit.audio)
                ? `${getVideoPlatformLabel(getAudioVideoPlatform(currentUnit.audio)!)} · ${currentUnit.lang} · ${formatMs(currentUnit.audio.startMs)}`
                : currentUnit.audio.kind === 'tts-blob'
                  ? `TTS · ${formatShortVoiceLabel(
                      settings.ttsProvider === 'google-cloud'
                        ? 'google-cloud'
                        : settings.ttsProvider === 'gemini'
                          ? settings.gemini.model
                          : settings.openaiCompat.model,
                      settings.ttsProvider === 'google-cloud'
                        ? settings.googleCloud.voice
                        : settings.ttsProvider === 'gemini'
                          ? settings.gemini.voice
                          : settings.openaiCompat.voice,
                    )}`
                  : `Quick Voice · ${currentUnit.lang}`}
            </span>
          </span>

          {/* Direct Voice / Model Role Switcher for Article / Text TTS (Google Cloud, Gemini & OpenAI-compat) */}
          {!isVideoSegmentAudio(currentUnit.audio) &&
            (settings.ttsProvider === 'google-cloud' ||
              settings.ttsProvider === 'gemini' ||
              settings.ttsProvider === 'openai-compat') && (
              <Select.Root
                value={
                  settings.ttsProvider === 'google-cloud'
                    ? `google-cloud::${settings.googleCloud.voice}`
                    : settings.ttsProvider === 'gemini'
                      ? `${settings.gemini.model}::${settings.gemini.voice}`
                      : `${settings.openaiCompat.model}::${settings.openaiCompat.voice}`
                }
                onValueChange={(val) => {
                  const sep = val.indexOf('::');
                  if (sep > 0) {
                    onSelectVoicePreset(val.slice(0, sep), val.slice(sep + 2));
                  }
                }}
              >
                <Select.Trigger
                  aria-label={t(locale, 'voicePickerLabel')}
                  className="tactile-btn hover-border inline-flex h-6 max-w-[138px] items-center gap-1 rounded-full border px-2 text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Volume2 className="h-3 w-3 shrink-0" style={{ color: 'var(--accent-source)' }} />
                  <span className="truncate">
                    {formatShortVoiceLabel(
                      settings.ttsProvider === 'google-cloud'
                        ? 'google-cloud'
                        : settings.ttsProvider === 'gemini'
                          ? settings.gemini.model
                          : settings.openaiCompat.model,
                      settings.ttsProvider === 'google-cloud'
                        ? settings.googleCloud.voice
                        : settings.ttsProvider === 'gemini'
                          ? settings.gemini.voice
                          : settings.openaiCompat.voice,
                    )}
                  </span>
                  <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                </Select.Trigger>
                <Select.Portal>
                  <Select.Content
                    position="popper"
                    sideOffset={4}
                    className="radix-pop-content z-50 max-h-64 overflow-y-auto rounded-lg border p-1 shadow-lg"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                    }}
                  >
                    <Select.Viewport>
                      {(settings.ttsProvider === 'google-cloud'
                        ? getGoogleCloudQuickVoiceOptions()
                        : settings.ttsProvider === 'gemini'
                          ? getGeminiQuickVoiceOptions(settings.gemini.model)
                          : getQuickVoiceOptions(
                              settings.openaiCompat.baseUrl,
                              settings.openaiCompat.model,
                            )
                      ).map((opt) => (
                        <Select.Item
                          key={opt.id}
                          value={opt.id}
                          className="cursor-pointer rounded-md px-2.5 py-1.5 text-[12px] outline-none data-[highlighted]:bg-[var(--bg-subtle)]"
                        >
                          <Select.ItemText>
                            {locale === 'en' ? opt.label : opt.labelZh}
                          </Select.ItemText>
                        </Select.Item>
                      ))}
                    </Select.Viewport>
                  </Select.Content>
                </Select.Portal>
              </Select.Root>
            )}

          {tracks.length > 1 && (
            <Select.Root
              value={activeTrackCode || tracks[0]?.trackId || tracks[0]?.languageCode || ''}
              onValueChange={onSelectTrack}
            >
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
                  className="radix-pop-content z-50 max-h-64 overflow-y-auto rounded-lg border p-1 shadow-lg"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <Select.Viewport>
                    {tracks.map((track) => {
                      const trackValue = track.trackId ?? track.languageCode;
                      return (
                        <Select.Item
                          key={`${trackValue}-${track.isAutoGenerated}`}
                          value={trackValue}
                          className="cursor-pointer rounded-md px-2.5 py-1.5 text-[12px] outline-none data-[highlighted]:bg-[var(--bg-subtle)]"
                        >
                          <Select.ItemText>
                            {track.name.toLowerCase() === track.languageCode.toLowerCase()
                              ? track.name
                              : `${track.name} (${track.languageCode})`}
                          </Select.ItemText>
                        </Select.Item>
                      );
                    })}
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
                {t(locale, 'blindMaskTooltip')}
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                onClick={onToggleBookmark}
                aria-label={isBookmarked ? t(locale, 'savedInVault') : t(locale, 'saveToVault')}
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
                {isBookmarked ? t(locale, 'savedInVault') : t(locale, 'saveToVault')}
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
            <span>{t(locale, 'adPausedNotice')}</span>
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
            <span className="min-w-0 flex-1 break-words">{state.errorMessage}</span>
            <div className="flex shrink-0 items-center gap-1.5">
              {/microphone|permission|dismissed|denied/i.test(state.errorMessage) && (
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

        {/* Compare Score Header (Screen 2) with Acoustic Studio Rewards */}
        {isComparing && (
          <ScoreRewardBanner
            locale={locale}
            latestScore={state.latestScore}
            attemptToken={state.attemptToken}
            comboStreak={state.comboStreak}
            playbackRate={playbackRate}
            rewardFeedbackMode={settings.rewardFeedbackMode}
            onToggleRewardSound={onToggleRewardSound}
          />
        )}

        {/* Primary Sentence Card (Active or Original Word Diff) */}
        <div
          className="relative overflow-hidden rounded-xl border p-4"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {showCardSheen && (
            <div
              key={`sheen-${state.attemptToken}`}
              aria-hidden="true"
              className="reward-card-sheen pointer-events-none absolute inset-x-0 top-0 h-[2px]"
              style={{
                backgroundColor:
                  scoreTier === 'perfect' ? 'var(--reward-gold)' : 'var(--semantic-correct)',
              }}
            />
          )}
          {isComparing && state.latestScore ? (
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
              <p className="text-[17px] font-medium leading-[1.65] tracking-[-0.01em] break-words">
                {state.latestScore.words.map((item, idx) => {
                  const id = buildMistakeId(item.word, currentUnit.lang);
                  const existing = mistakeWordsMap.get(id);
                  const isTracked = existing?.status === 'active';
                  const isIgnored = existing?.status === 'ignored';
                  return (
                    <React.Fragment key={`${item.word}-${idx}`}>
                      {idx > 0 && ' '}
                      <Popover.Root>
                        <Popover.Trigger asChild>
                          <button
                            type="button"
                            className="inline cursor-pointer rounded px-0.5 align-baseline transition-colors hover:bg-[var(--bg-subtle)]"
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
                              boxShadow: isTracked ? 'inset 0 -2px 0 var(--semantic-close)' : 'none',
                            }}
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
                            <div className="flex items-center justify-between gap-2 border-b pb-1.5" style={{ borderColor: 'var(--border-subtle)' }}>
                              <span className="truncate text-[13.5px] font-semibold">{item.word}</span>
                              {existing && existing.missCount > 0 && (
                                <span
                                  className="font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--semantic-missed-soft)',
                                    color: 'var(--semantic-missed)',
                                  }}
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
                                onClick={() => onSpeakWord(item.word, currentUnit.lang)}
                                className="tactile-btn hover-surface flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-medium"
                              >
                                <Volume2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-source)' }} />
                                <span>{t(locale, 'mistakeSpeakWord')}</span>
                              </button>
                              <Popover.Close asChild>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onToggleMistakeWord(item.word, currentUnit.lang, item.matchedSpoken)
                                  }
                                  className="tactile-btn hover-surface flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] font-medium"
                                >
                                  {isTracked ? (
                                    <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--semantic-correct)' }} />
                                  ) : (
                                    <BookmarkPlus className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--semantic-close)' }} />
                                  )}
                                  <span>
                                    {isTracked ? t(locale, 'mistakePinRemove') : t(locale, 'mistakePinAdd')}
                                  </span>
                                </button>
                              </Popover.Close>
                              {!isIgnored && (
                                <Popover.Close asChild>
                                  <button
                                    type="button"
                                    onClick={() => onIgnoreMistakeWord(item.word, currentUnit.lang)}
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
                    </React.Fragment>
                  );
                })}
              </p>

              {/* Subtle Interactive Hint + Auto-Captured Mistakes Footer */}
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
                  style={{
                    backgroundColor: 'var(--semantic-close-soft)',
                    color: 'var(--semantic-close)',
                  }}
                >
                  <span className="truncate font-medium">
                    {t(locale, 'mistakeFocusLabel')}:{' '}
                    <strong className="font-semibold">{currentUnit.focusWord}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => onSpeakWord(currentUnit.focusWord!, currentUnit.lang)}
                    className="tactile-btn inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Volume2 className="h-3 w-3" />
                    <span>{t(locale, 'mistakeSpeakWord')}</span>
                  </button>
                </div>
              )}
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
                    {t(locale, 'blindActiveHint')}
                  </span>
                </button>
              ) : (
                <p className="text-[18px] font-medium leading-[1.55] tracking-[-0.01em] break-words">
                  {currentUnit.focusWord
                    ? renderHighlightedText(currentUnit.text, currentUnit.focusWord)
                    : currentUnit.text}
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
                  <span className="font-semibold">{t(locale, 'trackOriginal')}</span>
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
              <span>{t(locale, 'playABSequential')}</span>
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
                    ? t(locale, 'statusPreparing')
                    : isRecording
                      ? `${t(locale, 'statusRecording')} · ${formatDurationSec(recordingElapsedMs)}`
                      : isPlaying
                        ? state.mode === 'sync-shadow'
                          ? t(locale, 'statusSyncShadow')
                          : t(locale, 'statusListening')
                        : t(locale, 'statusReady')}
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
                  {asrMode === 'local'
                    ? t(locale, 'asrLocal')
                    : asrMode === 'api'
                      ? t(locale, 'asrApi')
                      : asrMode === 'cloud'
                        ? t(locale, 'asrCloud')
                        : t(locale, 'asrOff')}
                </span>
              </div>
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
              <span>{t(locale, 'youSaidLabel')}</span>
              <span>
                {asrMode === 'local'
                  ? 'ASR · Local'
                  : asrMode === 'api'
                    ? 'ASR · SenseVoice'
                    : asrMode === 'cloud'
                      ? 'ASR · Cloud'
                      : 'Audio'}
              </span>
            </div>
            <p className="text-[13.5px] leading-relaxed">
              {state.latestScore.userWords.length === 0 ? (
                <span style={{ color: 'var(--text-muted)' }}>
                  {t(locale, 'noTranscriptHint')}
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
              {t(locale, 'youreSayingLabel')}
            </span>
            <span>
              {state.liveTranscript ||
                (isRecording
                  ? asrMode === 'api'
                    ? t(locale, 'apiAsrRecordingHint')
                    : t(locale, 'listeningDots')
                  : '—')}
            </span>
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
                  ? t(locale, 'countdownPaused')
                  : `${t(locale, 'countdownNextPrefix')} ${(countdownRemainingMs / 1000).toFixed(1)}s · ${t(locale, 'hoverToPause')}`}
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
              className="rounded-md px-2 py-1 whitespace-nowrap"
              style={{
                backgroundColor: state.mode === 'listen-repeat' ? 'var(--bg-surface)' : 'transparent',
                color: state.mode === 'listen-repeat' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {t(locale, 'modeListenRepeat')}
            </button>
            <button
              type="button"
              onClick={() => onSetMode('sync-shadow')}
              className="rounded-md px-2 py-1 whitespace-nowrap"
              style={{
                backgroundColor: state.mode === 'sync-shadow' ? 'var(--bg-surface)' : 'transparent',
                color: state.mode === 'sync-shadow' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {t(locale, 'modeSyncShadow')}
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
              <span style={{ color: 'var(--text-secondary)' }}>{t(locale, 'autoToggle')}</span>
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
              {t(locale, 'btnReplay')} <span className="keycap">R</span>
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
              {isRecording ? t(locale, 'btnStop') : isComparing ? t(locale, 'btnRetry') : t(locale, 'btnSpeak')}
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
              {t(locale, 'btnCompare')} <span className="keycap">A</span>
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
              {t(locale, 'btnNext')} <span className={isComparing ? 'keycap keycap-inverse' : 'keycap'}>N</span>
            </span>
          </button>
        </div>

        <p className="mt-2 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {t(locale, 'pttFooterHintPrefix')}{' '}
          <strong style={{ color: 'var(--text-secondary)' }}>Shift+Space</strong>{' '}
          {t(locale, 'pttFooterHintSuffix')}
        </p>
      </div>
    </div>
  );
};

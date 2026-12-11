import React from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowCounterClockwise,
  ArrowsLeftRight,
  Eye,
  EyeSlash,
  Gauge,
  Headphones,
  Lightning,
  Microphone,
  Repeat,
  SkipForward,
  Waveform,
} from '@phosphor-icons/react';
import type { LoopSetting, ShadowMode, UiLocale } from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { LOOP_STEPS, SPEED_STEPS } from '../../hooks/navigation';
import { SoftSoundWave } from './SoftSoundWave';

interface PracticeTransportDockProps {
  locale: UiLocale;
  mode: ShadowMode;
  playbackRate: number;
  loopTarget: LoopSetting;
  loopIteration: number;
  blindMasked: boolean;
  autoAdvance: boolean;
  isComparing: boolean;
  isRecording: boolean;
  isComparingPlayback: 'idle' | 'original' | 'user';
  hasUserRecording: boolean;
  micLevel: number;
  recordingElapsedMs: number;
  countdownPaused: boolean;
  countdownRemainingMs: number;
  countdownRatio: number;
  onSetMode: (mode: ShadowMode) => void;
  onCycleRate: () => void;
  onCycleLoop: () => void;
  onToggleBlind: () => void;
  onToggleAutoAdvance: (enabled: boolean) => void;
  onReplay: () => void;
  onToggleRecord: () => void;
  onPlayCompareAB: () => void;
  onNext: () => void;
}

const CountdownBar: React.FC<{
  locale: UiLocale;
  countdownPaused: boolean;
  countdownRemainingMs: number;
  countdownRatio: number;
  loopTarget: LoopSetting;
  loopIteration: number;
}> = ({ locale, countdownPaused, countdownRemainingMs, countdownRatio, loopTarget, loopIteration }) => (
  <div className="mb-2 space-y-1 px-0.5">
    <div
      className="h-1 w-full overflow-hidden rounded-full"
      style={{ backgroundColor: 'var(--bg-subtle)' }}
    >
      <div
        className="countdown-bar-fill h-full w-full rounded-full"
        style={{
          backgroundColor: 'var(--accent-primary)',
          transform: `scaleX(${countdownRatio})`,
        }}
      />
    </div>
    <div
      className="flex items-center justify-between font-mono-tabular text-[10.5px]"
      style={{ color: 'var(--text-secondary)' }}
    >
      <span>
        {countdownPaused
          ? t(locale, 'countdownPaused')
          : `${t(locale, 'countdownNextPrefix')} ${(countdownRemainingMs / 1000).toFixed(1)}s · ${t(locale, 'hoverToPause')}`}
      </span>
      {loopTarget !== 1 && (
        <span>
          Loop {loopIteration}/{loopTarget === 'infinite' ? '∞' : loopTarget}
        </span>
      )}
    </div>
  </div>
);

const PillControlRow: React.FC<{
  locale: UiLocale;
  mode: ShadowMode;
  playbackRate: number;
  loopTarget: LoopSetting;
  blindMasked: boolean;
  autoAdvance: boolean;
  onSetMode: (mode: ShadowMode) => void;
  onCycleRate: () => void;
  onCycleLoop: () => void;
  onToggleBlind: () => void;
  onToggleAutoAdvance: (enabled: boolean) => void;
}> = ({
  locale,
  mode,
  playbackRate,
  loopTarget,
  blindMasked,
  autoAdvance,
  onSetMode,
  onCycleRate,
  onCycleLoop,
  onToggleBlind,
  onToggleAutoAdvance,
}) => {
  const isSyncMode = mode === 'sync-shadow';
  const isRateCustom = Math.abs(playbackRate - 1.0) > 0.02;
  const isLoopCustom = loopTarget !== 1;
  const modeLabel = isSyncMode
    ? locale === 'en'
      ? 'Sync'
      : '同步'
    : locale === 'en'
      ? 'Repeat'
      : '复述';

  return (
    <div className="mb-2.5 flex items-center justify-between gap-1 overflow-x-auto">
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            data-sfx={isSyncMode ? 'toggle-off' : 'toggle-on'}
            onClick={() => onSetMode(isSyncMode ? 'listen-repeat' : 'sync-shadow')}
            data-active={isSyncMode}
            aria-label="Toggle shadowing mode"
            className="q-pill inline-flex h-7 shrink-0 items-center gap-1 px-2.5 text-[11px]"
          >
            {isSyncMode ? (
              <Waveform className="h-3.5 w-3.5 shrink-0" weight="duotone" />
            ) : (
              <Headphones className="h-3.5 w-3.5 shrink-0" weight="duotone" />
            )}
            <span>{modeLabel}</span>
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={6}
            className="radix-pop-content z-50 rounded-xl px-2.5 py-1 text-[11px]"
            style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
          >
            {isSyncMode ? t(locale, 'modeSyncShadow') : t(locale, 'modeListenRepeat')}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-sfx="cycle"
          data-sfx-step={Math.max(0, SPEED_STEPS.indexOf(playbackRate))}
          onClick={onCycleRate}
          data-active={isRateCustom}
          title="Cycle playback speed"
          className="q-pill font-mono-tabular inline-flex h-7 items-center gap-1 px-2 text-[11px]"
        >
          <Gauge className="h-3.5 w-3.5 shrink-0" weight="duotone" />
          <span>{playbackRate.toFixed(2).replace(/\.00$/, '.0')}x</span>
        </button>

        <button
          type="button"
          data-sfx="cycle"
          data-sfx-step={Math.max(0, LOOP_STEPS.indexOf(loopTarget))}
          onClick={onCycleLoop}
          data-active={isLoopCustom}
          title="Cycle repeat count per sentence"
          className="q-pill font-mono-tabular inline-flex h-7 items-center gap-1 px-2 text-[11px]"
        >
          <Repeat className="h-3.5 w-3.5 shrink-0" weight="duotone" />
          <span>{loopTarget === 'infinite' ? '∞' : `${loopTarget}x`}</span>
        </button>

        <button
          type="button"
          onClick={onToggleBlind}
          data-active={blindMasked}
          aria-pressed={blindMasked}
          title={t(locale, 'blindMaskTooltip')}
          className="q-pill inline-flex h-7 items-center gap-1 px-2 text-[11px]"
        >
          {blindMasked ? (
            <EyeSlash className="h-3.5 w-3.5 shrink-0" weight="duotone" />
          ) : (
            <Eye className="h-3.5 w-3.5 shrink-0" weight="duotone" />
          )}
          <span>{t(locale, 'blindPillLabel')}</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleAutoAdvance(!autoAdvance)}
          data-active={autoAdvance}
          aria-pressed={autoAdvance}
          aria-label="Auto-continue to next sentence"
          className="q-pill inline-flex h-7 items-center gap-1 px-2 text-[11px]"
        >
          <Lightning className="h-3.5 w-3.5 shrink-0" weight={autoAdvance ? 'fill' : 'duotone'} />
          <span>{t(locale, 'autoToggle')}</span>
        </button>
      </div>
    </div>
  );
};

const JellyTransportRow: React.FC<{
  locale: UiLocale;
  isComparing: boolean;
  isRecording: boolean;
  isCompareActive: boolean;
  hasUserRecording: boolean;
  micLevel: number;
  recordingElapsedMs: number;
  onReplay: () => void;
  onToggleRecord: () => void;
  onPlayCompareAB: () => void;
  onNext: () => void;
}> = ({
  locale,
  isComparing,
  isRecording,
  isCompareActive,
  hasUserRecording,
  micLevel,
  recordingElapsedMs,
  onReplay,
  onToggleRecord,
  onPlayCompareAB,
  onNext,
}) => {
  const recordBtnLabel = isRecording
    ? t(locale, 'btnStop')
    : isComparing
      ? t(locale, 'btnRetry')
      : t(locale, 'btnSpeak');

  return (
    <div className="flex items-end gap-2 pb-1">
      <button
        type="button"
        data-sfx="play"
        onClick={onReplay}
        className="q-button-soft flex h-11 w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 text-[10.5px]"
      >
        <ArrowCounterClockwise className="h-4 w-4" weight="duotone" />
        <span className="leading-none">{t(locale, 'btnReplay')}</span>
      </button>

      <div className="relative flex-1">
        {isRecording && <span aria-hidden="true" className="q-record-halo" />}
        <button
          type="button"
          data-sfx={isRecording ? 'record-stop' : 'record-start'}
          onClick={onToggleRecord}
          className={`relative flex h-12 w-full items-center justify-center gap-2 px-3 text-[13.5px] ${
            isRecording ? 'q-button-record' : 'q-button'
          }`}
        >
          {isRecording ? (
            <>
              <SoftSoundWave
                micLevel={micLevel}
                elapsedMs={recordingElapsedMs}
                active
                variant="button"
              />
              <span>{recordBtnLabel}</span>
            </>
          ) : (
            <>
              <Microphone className="h-5 w-5 shrink-0" weight="duotone" />
              <span>{recordBtnLabel}</span>
              <span className="keycap keycap-inverse">Space</span>
            </>
          )}
        </button>
      </div>

      <button
        type="button"
        data-sfx="play"
        disabled={!hasUserRecording}
        onClick={onPlayCompareAB}
        className="q-button-soft flex h-11 w-[54px] shrink-0 flex-col items-center justify-center gap-0.5 text-[10.5px] disabled:opacity-35"
        style={
          isCompareActive
            ? {
                backgroundColor: 'var(--accent-primary-soft)',
                borderColor: 'var(--accent-primary)',
                color: 'var(--accent-primary-ink)',
              }
            : undefined
        }
      >
        <ArrowsLeftRight className="h-4 w-4" weight="duotone" />
        <span className="leading-none">{t(locale, 'btnCompare')}</span>
      </button>

      <button
        type="button"
        data-sfx="next"
        onClick={onNext}
        className={`flex h-11 w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 text-[10.5px] ${
          isComparing ? 'q-button-highlight' : 'q-button-soft'
        }`}
      >
        <SkipForward className="h-4 w-4" weight={isComparing ? 'fill' : 'duotone'} />
        <span className="leading-none">{t(locale, 'btnNext')}</span>
      </button>
    </div>
  );
};

export const PracticeTransportDock: React.FC<PracticeTransportDockProps> = ({
  locale,
  mode,
  playbackRate,
  loopTarget,
  loopIteration,
  blindMasked,
  autoAdvance,
  isComparing,
  isRecording,
  isComparingPlayback,
  hasUserRecording,
  micLevel,
  recordingElapsedMs,
  countdownPaused,
  countdownRemainingMs,
  countdownRatio,
  onSetMode,
  onCycleRate,
  onCycleLoop,
  onToggleBlind,
  onToggleAutoAdvance,
  onReplay,
  onToggleRecord,
  onPlayCompareAB,
  onNext,
}) => (
  <div className="shrink-0 px-3 pb-3 pt-1">
    <div className="q-dock px-3 pb-2.5 pt-2.5">
      {isComparing && autoAdvance && (
        <CountdownBar
          locale={locale}
          countdownPaused={countdownPaused}
          countdownRemainingMs={countdownRemainingMs}
          countdownRatio={countdownRatio}
          loopTarget={loopTarget}
          loopIteration={loopIteration}
        />
      )}

      <PillControlRow
        locale={locale}
        mode={mode}
        playbackRate={playbackRate}
        loopTarget={loopTarget}
        blindMasked={blindMasked}
        autoAdvance={autoAdvance}
        onSetMode={onSetMode}
        onCycleRate={onCycleRate}
        onCycleLoop={onCycleLoop}
        onToggleBlind={onToggleBlind}
        onToggleAutoAdvance={onToggleAutoAdvance}
      />

      <JellyTransportRow
        locale={locale}
        isComparing={isComparing}
        isRecording={isRecording}
        isCompareActive={isComparingPlayback !== 'idle'}
        hasUserRecording={hasUserRecording}
        micLevel={micLevel}
        recordingElapsedMs={recordingElapsedMs}
        onReplay={onReplay}
        onToggleRecord={onToggleRecord}
        onPlayCompareAB={onPlayCompareAB}
        onNext={onNext}
      />

      <p className="mt-1.5 text-center text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
        {t(locale, 'pttFooterHintPrefix')}{' '}
        <strong style={{ color: 'var(--text-secondary)' }}>Shift+Space</strong>{' '}
        {t(locale, 'pttFooterHintSuffix')}
      </p>
    </div>
  </div>
);

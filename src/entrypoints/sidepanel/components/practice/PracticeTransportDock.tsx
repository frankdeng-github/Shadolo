import React from 'react';
import * as Switch from '@radix-ui/react-switch';
import { ArrowLeftRight, Mic, RotateCcw, SkipForward, Square } from 'lucide-react';
import type { LoopSetting, ShadowMode, UiLocale } from '../../../../core/types';
import { t } from '../../../../core/i18n';

interface PracticeTransportDockProps {
  locale: UiLocale;
  mode: ShadowMode;
  playbackRate: number;
  loopTarget: LoopSetting;
  loopIteration: number;
  autoAdvance: boolean;
  isComparing: boolean;
  isRecording: boolean;
  isComparingPlayback: 'idle' | 'original' | 'user';
  hasUserRecording: boolean;
  countdownPaused: boolean;
  countdownRemainingMs: number;
  countdownRatio: number;
  onSetMode: (mode: ShadowMode) => void;
  onCycleRate: () => void;
  onCycleLoop: () => void;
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
  <div className="mb-2.5 space-y-1">
    <div className="h-[2.5px] w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-subtle)' }}>
      <div
        className="countdown-bar-fill h-full w-full"
        style={{ backgroundColor: 'var(--text-primary)', transform: `scaleX(${countdownRatio})` }}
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

const InstrumentStrip: React.FC<{
  locale: UiLocale;
  mode: ShadowMode;
  playbackRate: number;
  loopTarget: LoopSetting;
  autoAdvance: boolean;
  onSetMode: (mode: ShadowMode) => void;
  onCycleRate: () => void;
  onCycleLoop: () => void;
  onToggleAutoAdvance: (enabled: boolean) => void;
}> = ({
  locale,
  mode,
  playbackRate,
  loopTarget,
  autoAdvance,
  onSetMode,
  onCycleRate,
  onCycleLoop,
  onToggleAutoAdvance,
}) => {
  const isLoopCustom = loopTarget !== 1;

  return (
    <div className="mb-2.5 flex items-center justify-between gap-1.5">
      <div
        className="inline-flex rounded-lg border p-0.5 text-[11.5px] font-medium"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-subtle)' }}
        role="group"
        aria-label="Shadowing mode"
      >
        {(['listen-repeat', 'sync-shadow'] as const).map((option) => {
          const active = mode === option;
          return (
            <button
              key={option}
              type="button"
              onClick={() => onSetMode(option)}
              className="rounded-md px-2 py-1 whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {option === 'listen-repeat' ? t(locale, 'modeListenRepeat') : t(locale, 'modeSyncShadow')}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onCycleRate}
          title="Cycle playback speed"
          className="tactile-btn hover-border font-mono-tabular h-7 rounded-lg border px-2 text-[11.5px] font-medium"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          {playbackRate.toFixed(2).replace(/\.00$/, '.0')}x
        </button>

        <button
          type="button"
          onClick={onCycleLoop}
          title="Cycle repeat count per sentence"
          className="tactile-btn hover-border font-mono-tabular h-7 rounded-lg border px-2 text-[11.5px] font-medium"
          style={{
            backgroundColor: isLoopCustom ? 'var(--accent-source-soft)' : 'var(--bg-surface)',
            borderColor: isLoopCustom ? 'var(--accent-source)' : 'var(--border-subtle)',
            color: isLoopCustom ? 'var(--accent-source)' : 'var(--text-primary)',
          }}
        >
          {loopTarget === 'infinite' ? '∞' : `${loopTarget}x`}
        </button>

        <label
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[11.5px]"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <span style={{ color: 'var(--text-secondary)' }}>{t(locale, 'autoToggle')}</span>
          <Switch.Root
            checked={autoAdvance}
            onCheckedChange={onToggleAutoAdvance}
            aria-label="Auto-continue to next sentence"
            className="relative h-4 w-7 rounded-full transition-colors"
            style={{ backgroundColor: autoAdvance ? 'var(--accent-source)' : 'var(--border-strong)' }}
          >
            <Switch.Thumb
              className="block h-3 w-3 rounded-full bg-white shadow transition-transform"
              style={{ transform: autoAdvance ? 'translateX(14px)' : 'translateX(2px)' }}
            />
          </Switch.Root>
        </label>
      </div>
    </div>
  );
};

export const PracticeTransportDock: React.FC<PracticeTransportDockProps> = ({
  locale,
  mode,
  playbackRate,
  loopTarget,
  loopIteration,
  autoAdvance,
  isComparing,
  isRecording,
  isComparingPlayback,
  hasUserRecording,
  countdownPaused,
  countdownRemainingMs,
  countdownRatio,
  onSetMode,
  onCycleRate,
  onCycleLoop,
  onToggleAutoAdvance,
  onReplay,
  onToggleRecord,
  onPlayCompareAB,
  onNext,
}) => {
  const isCompareActive = isComparingPlayback !== 'idle';
  const recordBtnLabel = isRecording
    ? t(locale, 'btnStop')
    : isComparing
      ? t(locale, 'btnRetry')
      : t(locale, 'btnSpeak');

  return (
    <div
      className="shrink-0 border-t px-3.5 pb-3 pt-2.5"
      style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
    >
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

      <InstrumentStrip
        locale={locale}
        mode={mode}
        playbackRate={playbackRate}
        loopTarget={loopTarget}
        autoAdvance={autoAdvance}
        onSetMode={onSetMode}
        onCycleRate={onCycleRate}
        onCycleLoop={onCycleLoop}
        onToggleAutoAdvance={onToggleAutoAdvance}
      />

      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={onReplay}
          className="tactile-btn hover-surface flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11.5px] font-medium"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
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
            {recordBtnLabel}
            <span className="keycap keycap-inverse">Space</span>
          </span>
        </button>

        <button
          type="button"
          disabled={!hasUserRecording}
          onClick={onPlayCompareAB}
          className="tactile-btn hover-surface flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11.5px] font-medium disabled:opacity-40"
          style={{
            backgroundColor: isCompareActive ? 'var(--accent-source-soft)' : 'var(--bg-surface)',
            borderColor: isCompareActive ? 'var(--accent-source)' : 'var(--border-subtle)',
            color: isCompareActive ? 'var(--accent-source)' : 'var(--text-primary)',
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
  );
};

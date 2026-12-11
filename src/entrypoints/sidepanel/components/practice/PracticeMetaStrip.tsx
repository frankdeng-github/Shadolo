import React from 'react';
import * as Select from '@radix-ui/react-select';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  ArrowsClockwise,
  Article,
  CaretDown,
  CircleNotch,
  FilmSlate,
  SpeakerHigh,
  TelevisionSimple,
  YoutubeLogo,
} from '@phosphor-icons/react';
import {
  isVideoSegmentAudio,
  type CaptionTrackInfo,
  type ShadowUnit,
  type UiLocale,
  type UserSettings,
} from '../../../../core/types';
import { t } from '../../../../core/i18n';
import { formatSourceBadgeLabel, getQuickVoiceSelectConfig } from './practiceHelpers';

interface PracticeMetaStripProps {
  locale: UiLocale;
  settings: UserSettings;
  currentUnit: ShadowUnit;
  tracks: CaptionTrackInfo[];
  activeTrackCode: string;
  isCapturing?: boolean;
  onCaptureActiveTab: () => void;
  onSelectTrack: (langCode: string) => void;
  onSelectVoicePreset: (model: string, voice: string) => void;
}

const SourcePlatformGlyph: React.FC<{ sourceKind: ShadowUnit['sourceKind'] }> = ({ sourceKind }) => {
  if (sourceKind === 'youtube') {
    return <YoutubeLogo className="h-3.5 w-3.5 shrink-0" weight="duotone" style={{ color: '#FF4D4F' }} />;
  }
  if (sourceKind === 'netflix') {
    return <FilmSlate className="h-3.5 w-3.5 shrink-0" weight="duotone" style={{ color: '#E50914' }} />;
  }
  if (sourceKind === 'bilibili') {
    return <TelevisionSimple className="h-3.5 w-3.5 shrink-0" weight="duotone" style={{ color: '#FB7299' }} />;
  }
  return <Article className="h-3.5 w-3.5 shrink-0" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />;
};

const VoicePresetPicker: React.FC<{
  locale: UiLocale;
  quickVoice: NonNullable<ReturnType<typeof getQuickVoiceSelectConfig>>;
  onSelectVoicePreset: (model: string, voice: string) => void;
}> = ({ locale, quickVoice, onSelectVoicePreset }) => (
  <Select.Root
    value={quickVoice.value}
    onValueChange={(val) => {
      const sep = val.indexOf('::');
      if (sep > 0) onSelectVoicePreset(val.slice(0, sep), val.slice(sep + 2));
    }}
  >
    <Select.Trigger
      aria-label={t(locale, 'voicePickerLabel')}
      className="tactile-btn hover-border inline-flex h-7 max-w-[144px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <SpeakerHigh className="h-3.5 w-3.5 shrink-0" weight="duotone" style={{ color: 'var(--accent-primary-ink)' }} />
      <span className="truncate">{quickVoice.shortLabel}</span>
      <CaretDown className="h-3 w-3 shrink-0" weight="bold" style={{ color: 'var(--text-muted)' }} />
    </Select.Trigger>
    <Select.Portal>
      <Select.Content
        position="popper"
        sideOffset={6}
        className="radix-pop-content z-50 max-h-64 overflow-y-auto rounded-2xl border p-1.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <Select.Viewport>
          {quickVoice.options.map((opt) => (
            <Select.Item
              key={opt.id}
              value={opt.id}
              className="cursor-pointer rounded-xl px-2.5 py-1.5 text-[12px] font-medium outline-none data-[highlighted]:bg-[var(--accent-primary-soft)] data-[highlighted]:text-[var(--accent-primary-ink)]"
            >
              <Select.ItemText>{locale === 'en' ? opt.label : opt.labelZh}</Select.ItemText>
            </Select.Item>
          ))}
        </Select.Viewport>
      </Select.Content>
    </Select.Portal>
  </Select.Root>
);

const CaptionTrackPicker: React.FC<{
  tracks: CaptionTrackInfo[];
  activeTrackCode: string;
  onSelectTrack: (langCode: string) => void;
}> = ({ tracks, activeTrackCode, onSelectTrack }) => (
  <Select.Root
    value={activeTrackCode || tracks[0]?.trackId || tracks[0]?.languageCode || ''}
    onValueChange={onSelectTrack}
  >
    <Select.Trigger
      aria-label="Caption track"
      className="tactile-btn inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-secondary)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <Select.Value />
      <CaretDown className="h-3 w-3" weight="bold" />
    </Select.Trigger>
    <Select.Portal>
      <Select.Content
        position="popper"
        sideOffset={6}
        className="radix-pop-content z-50 max-h-64 overflow-y-auto rounded-2xl border p-1.5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <Select.Viewport>
          {tracks.map((track) => {
            const trackValue = track.trackId ?? track.languageCode;
            const label =
              track.name.toLowerCase() === track.languageCode.toLowerCase()
                ? track.name
                : `${track.name} (${track.languageCode})`;
            return (
              <Select.Item
                key={`${trackValue}-${track.isAutoGenerated}`}
                value={trackValue}
                className="cursor-pointer rounded-xl px-2.5 py-1.5 text-[12px] font-medium outline-none data-[highlighted]:bg-[var(--accent-primary-soft)] data-[highlighted]:text-[var(--accent-primary-ink)]"
              >
                <Select.ItemText>{label}</Select.ItemText>
              </Select.Item>
            );
          })}
        </Select.Viewport>
      </Select.Content>
    </Select.Portal>
  </Select.Root>
);

/**
 * Quiet single-row source context strip floating above the lyric stream.
 */
export const PracticeMetaStrip: React.FC<PracticeMetaStripProps> = ({
  locale,
  settings,
  currentUnit,
  tracks,
  activeTrackCode,
  isCapturing = false,
  onCaptureActiveTab,
  onSelectTrack,
  onSelectVoicePreset,
}) => {
  const quickVoice = !isVideoSegmentAudio(currentUnit.audio)
    ? getQuickVoiceSelectConfig(settings)
    : null;

  return (
    <div className="flex shrink-0 items-center justify-between gap-2 px-3.5 pb-1 pt-0.5">
      <span
        className="inline-flex min-w-0 max-w-[235px] items-center gap-1.5 truncate rounded-full border px-2.5 py-1 text-[11.5px] font-medium"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
          boxShadow: 'var(--shadow-card)',
        }}
        title={currentUnit.sourceTitle}
      >
        <SourcePlatformGlyph sourceKind={currentUnit.sourceKind} />
        <span className="truncate">{formatSourceBadgeLabel(currentUnit, settings)}</span>
      </span>

      <div className="flex shrink-0 items-center gap-1.5">
        {quickVoice && (
          <VoicePresetPicker
            locale={locale}
            quickVoice={quickVoice}
            onSelectVoicePreset={onSelectVoicePreset}
          />
        )}
        {tracks.length > 1 && (
          <CaptionTrackPicker
            tracks={tracks}
            activeTrackCode={activeTrackCode}
            onSelectTrack={onSelectTrack}
          />
        )}
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              data-sfx="cycle"
              disabled={isCapturing}
              onClick={onCaptureActiveTab}
              aria-label={t(locale, 'reloadActiveTab')}
              className="tactile-btn hover-border inline-flex h-7 w-7 items-center justify-center rounded-full border disabled:opacity-60"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              {isCapturing ? (
                <CircleNotch className="h-3.5 w-3.5 animate-spin" weight="bold" />
              ) : (
                <ArrowsClockwise className="h-3.5 w-3.5" weight="bold" />
              )}
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              sideOffset={6}
              className="radix-pop-content z-50 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium"
              style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-canvas)' }}
            >
              {t(locale, 'reloadActiveTab')}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </div>
    </div>
  );
};

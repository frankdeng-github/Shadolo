import React from 'react';
import * as Select from '@radix-ui/react-select';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  Bookmark,
  ChevronDown,
  Eye,
  EyeOff,
  FileText,
  Film,
  Volume2,
  Youtube,
} from 'lucide-react';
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
  currentIndex: number;
  totalUnits: number;
  tracks: CaptionTrackInfo[];
  activeTrackCode: string;
  blindMasked: boolean;
  isBookmarked: boolean;
  onSelectTrack: (langCode: string) => void;
  onSelectVoicePreset: (model: string, voice: string) => void;
  onToggleBlind: () => void;
  onToggleBookmark: () => void;
}

const SourcePlatformGlyph: React.FC<{ sourceKind: ShadowUnit['sourceKind'] }> = ({ sourceKind }) => {
  if (sourceKind === 'youtube') {
    return <Youtube className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-record)' }} />;
  }
  if (sourceKind === 'netflix') {
    return <Film className="h-3.5 w-3.5 shrink-0" style={{ color: '#E50914' }} />;
  }
  return <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-source)' }} />;
};

export const PracticeMetaStrip: React.FC<PracticeMetaStripProps> = ({
  locale,
  settings,
  currentUnit,
  currentIndex,
  totalUnits,
  tracks,
  activeTrackCode,
  blindMasked,
  isBookmarked,
  onSelectTrack,
  onSelectVoicePreset,
  onToggleBlind,
  onToggleBookmark,
}) => {
  const quickVoice = !isVideoSegmentAudio(currentUnit.audio)
    ? getQuickVoiceSelectConfig(settings)
    : null;

  return (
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
          <SourcePlatformGlyph sourceKind={currentUnit.sourceKind} />
          <span className="truncate">{formatSourceBadgeLabel(currentUnit, settings)}</span>
        </span>

        {quickVoice && (
          <Select.Root
            value={quickVoice.value}
            onValueChange={(val) => {
              const sep = val.indexOf('::');
              if (sep > 0) onSelectVoicePreset(val.slice(0, sep), val.slice(sep + 2));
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
              <span className="truncate">{quickVoice.shortLabel}</span>
              <ChevronDown className="h-3 w-3 shrink-0" style={{ color: 'var(--text-secondary)' }} />
            </Select.Trigger>
            <Select.Portal>
              <Select.Content
                position="popper"
                sideOffset={4}
                className="radix-pop-content z-50 max-h-64 overflow-y-auto rounded-lg border p-1 shadow-lg"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
              >
                <Select.Viewport>
                  {quickVoice.options.map((opt) => (
                    <Select.Item
                      key={opt.id}
                      value={opt.id}
                      className="cursor-pointer rounded-md px-2.5 py-1.5 text-[12px] outline-none data-[highlighted]:bg-[var(--bg-subtle)]"
                    >
                      <Select.ItemText>{locale === 'en' ? opt.label : opt.labelZh}</Select.ItemText>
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
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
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
                        className="cursor-pointer rounded-md px-2.5 py-1.5 text-[12px] outline-none data-[highlighted]:bg-[var(--bg-subtle)]"
                      >
                        <Select.ItemText>{label}</Select.ItemText>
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
          {String(currentIndex + 1).padStart(2, '0')} / {String(totalUnits).padStart(2, '0')}
        </span>

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              onClick={onToggleBlind}
              aria-label="Toggle blind listen mask"
              aria-pressed={blindMasked}
              className="tactile-btn hover-surface inline-flex h-7 items-center gap-1 rounded-lg border px-1.5 text-[11px]"
              style={{
                backgroundColor: blindMasked ? 'var(--text-primary)' : 'var(--bg-surface)',
                color: blindMasked ? 'var(--bg-canvas)' : 'var(--text-secondary)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {blindMasked ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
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
              <Bookmark className="h-3.5 w-3.5" fill={isBookmarked ? 'currentColor' : 'none'} strokeWidth={1.8} />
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
  );
};
